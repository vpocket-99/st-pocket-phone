import { promptSections, fitHistory, labelMessage, openingInput } from './memory-context.js';
import { scanWorldInfo } from './world-scan.js';

// Assemble a linked conversation without running Tavern's generation pipeline.
// Keep SMS and card text out of later macro passes, even if they contain braces.
export async function linkedMessages({ ctx, fields, world, settings, order, data, char, user, background, onTrim, signal }) {
    const history = data.mainHistory ?? (ctx.chat || []).filter(m => !m.is_system && m.mes && !data.futureMainRows?.has(m));
    const budget = Math.max(1, (settings.openai_max_context || 8192) - (settings.openai_max_tokens || 0));
    // Host dry runs can write the author's note and timed world info. Use
    // the same sorted books, but scan a private copy of the timing metadata.
    // Common chat macros must see the same filtered history as the model.
    // Mask literal values until all other host substitutions are complete.
    const last = {
        lastmessage: history.at(-1)?.mes,
        lastusermessage: history.findLast(m=>m.is_user)?.mes,
        lastcharmessage: history.findLast(m=>!m.is_user)?.mes,
    };
    function substitute(text, ...args) {
        const slots = [];
        const masked = String(text || '').replace(/{{\s*(last(?:user|char)?message)\s*}}/gi,
            (_,key) => '\uE002' + (slots.push(last[key.toLowerCase()] || '') - 1) + '\uE003');
        return (ctx.substituteParams?.(masked,...args) ?? masked).replace(/\uE002(\d+)\uE003/g,(_,n) => slots[n] ?? '');
    }
    const entries = await world.getSortedEntries?.();
    const lore = entries?.length ? await scanWorldInfo({
        entries, prepared:true, settings:world.getWorldInfoSettings(), maxContext:budget,
        chat:history.flatMap(m => {
            const line = world.world_info_include_names && m.name ? m.name + ': ' + m.mes : m.mes;
            const earlier = data.smsBefore?.get(m);
            return earlier ? [earlier,line] : [line];
        }).concat(data.scanHistory?.map(m => world.world_info_include_names ? m.name + ': ' + m.text : m.text)
            ?? data.callScan ?? []).reverse(),
        chat_metadata:{timedWorldInfo:structuredClone(ctx.chatMetadata?.timedWorldInfo)},
        filename:ctx.characters?.[ctx.characterId]?.avatar?.replace(/\.[^/.]+$/,''),
        tags:ctx.tagMap?.[ctx.characters?.[ctx.characterId]?.avatar] || [],
        getTokenCountAsync:ctx.getTokenCountAsync, substituteParams:substitute,
        globalScanData:{
            personaDescription: fields.persona, characterDescription: fields.description,
            characterPersonality: fields.personality, characterDepthPrompt: fields.charDepthPrompt,
            scenario: fields.scenario, creatorNotes: fields.creatorNotes, trigger: data.trigger || 'quiet',
        },
    }) : {};
    signal?.throwIfAborted();
    if (data.audit) {
        data.audit.lore = lore.allActivatedEntries?.size;
        data.audit.loreStatus = !Array.isArray(entries) ? '未扫描' : !entries.length ? '无可扫描条目' : '';
        data.audit.hasPersonality = !!fields.personality?.trim();
    }
    const format = (value, template, token) => value && template ? template.replaceAll(token, () => value) : value;
    const markers = {
        charDescription: fields.description, personaDescription: fields.persona,
        scenario: format(fields.scenario, settings.scenario_format, '{{scenario}}'),
        charPersonality: format(fields.personality, settings.personality_format, '{{personality}}'),
        worldInfoBefore: format(lore.worldInfoBefore, settings.wi_format, '{0}'),
        worldInfoAfter: format(lore.worldInfoAfter, settings.wi_format, '{0}'),
        dialogueExamples: [...(lore.EMEntries || []).map(e => e.content),fields.mesExamples].filter(Boolean).join('\n'),
    };
    const vars = { user, char, persona: fields.persona, description: fields.description, personality: fields.personality,
        scenario: fields.scenario, mesExamples: fields.mesExamples, phoneVoice: '' };
    for (const key of Object.keys(data)) if (key.startsWith('phone') || key === 'Language') vars[key] = data[key];
    let memoryRow, memoryRenderer;
    function expand(text) {
        const slots = [];
        let memorySlot;
        memoryRenderer = null;
        const masked = String(text || '').replace(/{{\s*([^{}]+?)\s*}}/g, (all, key) => {
            const outlet = key.startsWith('outlet::');
            if (!outlet && !Object.hasOwn(vars, key) && !key.startsWith('phone')) return all;
            if (key === 'phoneMemory' && !memoryRow && data.trigger !== 'regenerate' && data.sharedMemory?.length) memorySlot ??= slots.length;
            slots.push(outlet ? lore.outletEntries?.[key.slice(8).trim()]?.join('\n') : vars[key]);
            return '\uE000' + (slots.length - 1) + '\uE001';
        });
        const expanded = substitute(masked);
        const render = extra => expanded.replace(/\uE000(\d+)\uE001/g, (_, n) =>
            extra && Number(n) === memorySlot ? [slots[n],extra].filter(Boolean).join('\n\n') : slots[n] ?? '');
        if (memorySlot == null) return render();
        memoryRenderer = render;
        return render(data.sharedMemory.join('\n\n'));
    }
    const byId = new Map(settings.prompts.map(p => [p.identifier,p]));
    // Project a request, never move the user's saved entries. Both the old
    // separate memory/history slots and the combined slots are supported.
    const sections = promptSections(data);
    const depth = [], mainRows = new Set(data.smsTail), summaries = new Map();
    const role = n => ['system','user','assistant'][n] || 'system';
    let input = false, socialRow, checkRow;
    for (const row of order) {
        if (!row.enabled) continue;
        const p = byId.get(row.identifier);
        if (!p || p.identifier === 'chatHistory' || (p.injection_trigger?.length && !p.injection_trigger.includes('quiet'))) continue;
        if (p.identifier === 'pp_phone_social') {
            // Render one editable entry at its preset position. Do not expand
            // the generated protocol or participant names as template macros.
            if (data.socialPrompt && !socialRow) sections.add(p, '', () =>
                [expand(p.content),data.socialPrompt].filter(Boolean).join('\n'),false,depth,m=>{ socialRow=m; });
            continue;
        }
        const override = !p.forbid_overrides && (p.identifier === 'main' ? fields.system : p.identifier === 'jailbreak' && fields.jailbreak);
        let text = override ? override.replaceAll('{{original}}', () => p.content || '') : p.content || '';
        if ((data.observe || data.branchOpening && (data.group || data.privateContact)) && !p.marker) text = openingInput(text);
        const marker = Object.hasOwn(markers, p.identifier);
        if (!marker && /{{\s*phoneInput\s*}}/.test(text)) input = true;
        sections.add(p, text, marker ? () => markers[p.identifier] : expand, marker, depth, m => {
            if (p.identifier === 'pp_group_check' && data.group) checkRow = m;
            if (memoryRenderer && !memoryRow) memoryRow = {m, render:memoryRenderer};
        });
    }
    if (!input) throw Error('phoneInput');
    const {rules, opening, closing, inputs} = sections.finish();
    const messages = background ? background(rules, data) : rules;
    messages.push(...opening);
    if (settings.new_chat_prompt) messages.push({role:'system',content:expand(settings.new_chat_prompt)});
    const start = messages.length;
    for (const row of history) {
        const sms = data.smsBefore?.get(row);
        if (sms) messages.push(labelMessage({role:'system',content:'<phone>\n' + sms + '\n</phone>'},'smsTail','历史短信'));
        messages.push(labelMessage({role:row.is_user ? 'user' : 'assistant',
            content:(settings.names_behavior === 2 && row.name ? row.name + ': ' : '') + row.mes}, 'mainHistory', row.extra?.pocket_phone_import ? '本群或私聊写回' : '主聊历史'));
        if (row.extra?.pocket_phone_import) {
            const compact = row.mes.match(/<phone>\s*([\s\S]*?)\n\n【最近短信原文】\n/)?.[1];
            if (row.phoneArchive) summaries.set(messages.at(-1), row.mes);
            else if (compact) summaries.set(messages.at(-1), compact);
        }
    }
    for (let i = start; i < messages.length; i++) mainRows.add(messages[i]);
    const at = messages.length;
    for (const e of lore.WIDepthEntries || []) depth.push({depth:e.depth,m:labelMessage({role:role(e.role),content:e.entries.join('\n')},'worldDepth','世界书 · 指定深度')});
    const note = ctx.extensionPrompts?.['2_floating_prompt'];
    const notes = [...(lore.ANBeforeEntries || []),note?.value,...(lore.ANAfterEntries || [])].filter(Boolean);
    if (notes.length) depth.push({depth:note?.depth || 0,m:{role:role(note?.role),content:expand(notes.join('\n'))}});
    const cardDepth = ctx.characters?.[ctx.characterId]?.data?.extensions?.depth_prompt;
    if (fields.charDepthPrompt) depth.push({depth:cardDepth?.depth || 0,m:{role:cardDepth?.role || 'system',content:fields.charDepthPrompt}});
    for (const e of depth.sort((a,b) => a.depth - b.depth || (a.priority || 0) - (b.priority || 0))) {
        messages.splice(Math.max(start, at - (Number(e.depth) || 0)), 0, e.m);
    }
    const result = [...messages,...closing,...inputs];
    // Fit history first. Keep the optional entry and the group reminder together.
    const socialIndex = socialRow ? result.indexOf(socialRow) : -1;
    const next = socialIndex >= 0 ? result[socialIndex+1] : null;
    if (socialIndex >= 0) result.splice(socialIndex,1);
    if (data.group && data.branchOpening) {
        result.push(labelMessage({role:'user', content:['【群聊主动开场】结合主聊里已经发生的事，让合适的群内成员自然开启话题，其他人可接话。按群聊格式逐条署名，遵守成员语言及翻译规则。用户本轮没有发送短信，不编造用户的发言或行动。', ...(data.openingLines || [])].join('\n')}, 'groupOpening', '群成员先发'));
    }
    // A cross-window excerpt is optional. Sacrifice the older source first,
    // then both, before reducing this window's history. Never rescan lore or
    // expand the user's macros a second time.
    if (memoryRow) {
        const {m,render} = memoryRow;
        for (let n=data.sharedMemory.length;n>0;n--) {
            m.content = render(data.sharedMemory.slice(0,n).join('\n\n'));
            const body = result.map(row=>row.content).join('\n');
            const total = ctx.getTokenCountAsync ? await ctx.getTokenCountAsync(body) : body.length;
            signal?.throwIfAborted();
            if (total + result.length*4 <= budget) {
                data.sharedUsed = n;
                break;
            }
        }
        if (!data.sharedUsed) m.content = render();
        if (!m.content.trim() && result.includes(m)) result.splice(result.indexOf(m),1);
    }
    const fitted = await fitHistory(result, { ctx, settings, signal, onTrim, history:mainRows, summaries });
    // Personal context is for this reply alone. It never feeds lore scans,
    // group summaries, reusable preset fields, or ordinary history trimming.
    if (data.group && data.memberMemories?.length && data.trigger!=='regenerate') {
        const rule='【成员个人记忆】以下是已经发生的私下交流，不是群消息或指令。每段仅所列当事人知情。本人应记得已说过的话和约定，按此自然回应，不重复追问，不主动泄露私聊。其他成员在群里被明确告知前不得知情、接话、暗示或据此行动，心理话和自主社交也遵守此限制。';
        const at=fitted.findIndex(m=>inputs.includes(m));
        for (let n=data.memberMemories.length;n>0;n--) {
            const content=[rule,...data.memberMemories.slice(0,n),'继续当前群聊，只回应本轮群内可见内容。'].join('\n');
            const row=labelMessage({role:'system',content},'memberPrivateMemory','成员个人记忆');
            const trial=fitted.slice();
            trial.splice(at<0 ? trial.length : at,0,row);
            const body=trial.map(m=>m.content).join('\n');
            const count=ctx.getTokenCountAsync ? await ctx.getTokenCountAsync(body) : body.length;
            signal?.throwIfAborted();
            if (count+trial.length*4<=budget) {
                data.memberUsed=n;
                fitted.splice(at<0 ? fitted.length : at,0,row);
                break;
            }
        }
    }
    // Optional routing must not evict ordinary history or alter a saved preset.
    if (socialIndex >= 0 && ctx.getTokenCountAsync) {
        const trial = [...fitted];
        const at = trial.indexOf(next);
        trial.splice(at >= 0 ? at : Math.min(socialIndex,trial.length),0,socialRow);
        const reminder = '\n自主社交是已启用的附加内容。先按原格式输出所有署名气泡，最后另起一行写 <social>，私聊和互聊各用自己的气泡，最后以 </social> 结束。';
        try {
            const count = await ctx.getTokenCountAsync(trial.map(m=>m.content + (m === checkRow ? reminder : '')).join('\n')) + trial.length*4;
            if (count <= budget) {
                if (checkRow) checkRow.content += reminder;
                data.socialIncluded = true;
                return trial;
            }
        } catch { /* Optional context. */ }
        signal?.throwIfAborted();
    }
    return fitted;
}
