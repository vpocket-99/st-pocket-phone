import { promptSections, fitHistory } from './memory-context.js';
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
    function expand(text) {
        const slots = [];
        const masked = String(text || '').replace(/{{\s*([^{}]+?)\s*}}/g, (all, key) => {
            const outlet = key.startsWith('outlet::');
            if (!outlet && !Object.hasOwn(vars, key) && !key.startsWith('phone')) return all;
            slots.push(outlet ? lore.outletEntries?.[key.slice(8).trim()]?.join('\n') : vars[key]);
            return '\uE000' + (slots.length - 1) + '\uE001';
        });
        return substitute(masked).replace(/\uE000(\d+)\uE001/g, (_, n) => slots[n] ?? '');
    }
    const byId = new Map(settings.prompts.map(p => [p.identifier,p]));
    // Project a request, never move the user's saved entries. Both the old
    // separate memory/history slots and the combined slots are supported.
    const sections = promptSections(data);
    const depth = [], mainRows = new Set(data.smsTail), summaries = new Map();
    const role = n => ['system','user','assistant'][n] || 'system';
    let input = false;
    for (const row of order) {
        if (!row.enabled) continue;
        const p = byId.get(row.identifier);
        if (!p || p.identifier === 'chatHistory' || (p.injection_trigger?.length && !p.injection_trigger.includes('quiet'))) continue;
        const override = !p.forbid_overrides && (p.identifier === 'main' ? fields.system : p.identifier === 'jailbreak' && fields.jailbreak);
        const text = override ? override.replaceAll('{{original}}', () => p.content || '') : p.content || '';
        const marker = Object.hasOwn(markers, p.identifier);
        if (!marker && /{{\s*phoneInput\s*}}/.test(text)) input = true;
        sections.add(p, text, marker ? () => markers[p.identifier] : expand, marker, depth);
    }
    if (!input) throw Error('phoneInput');
    const {rules, opening, closing, inputs} = sections.finish();
    const messages = background ? background(rules, data) : rules;
    messages.push(...opening);
    if (settings.new_chat_prompt) messages.push({role:'system',content:expand(settings.new_chat_prompt)});
    const start = messages.length;
    for (const row of history) {
        const sms = data.smsBefore?.get(row);
        if (sms) messages.push({role:'system',content:'<phone>\n' + sms + '\n</phone>'});
        messages.push({role:row.is_user ? 'user' : 'assistant',
            content:(settings.names_behavior === 2 && row.name ? row.name + ': ' : '') + row.mes});
        if (row.extra?.pocket_phone_import) {
            const compact = row.mes.match(/<phone>\s*([\s\S]*?)\n\n【最近短信原文】\n/)?.[1];
            if (compact) summaries.set(messages.at(-1), compact);
        }
    }
    for (let i = start; i < messages.length; i++) mainRows.add(messages[i]);
    const at = messages.length;
    for (const e of lore.WIDepthEntries || []) depth.push({depth:e.depth,m:{role:role(e.role),content:e.entries.join('\n')}});
    const note = ctx.extensionPrompts?.['2_floating_prompt'];
    const notes = [...(lore.ANBeforeEntries || []),note?.value,...(lore.ANAfterEntries || [])].filter(Boolean);
    if (notes.length) depth.push({depth:note?.depth || 0,m:{role:role(note?.role),content:expand(notes.join('\n'))}});
    const cardDepth = ctx.characters?.[ctx.characterId]?.data?.extensions?.depth_prompt;
    if (fields.charDepthPrompt) depth.push({depth:cardDepth?.depth || 0,m:{role:cardDepth?.role || 'system',content:fields.charDepthPrompt}});
    for (const e of depth.sort((a,b) => a.depth - b.depth || (a.priority || 0) - (b.priority || 0))) {
        messages.splice(Math.max(start, at - (Number(e.depth) || 0)), 0, e.m);
    }
    const result = [...messages,...closing,...inputs];
    return fitHistory(result, { ctx, settings, signal, onTrim, history:mainRows, summaries });
}
