// Only the shipped bundle supplies defaults. Never derive a new preset from live
// settings, a named user preset, or the currently projected conversation mode.
const basicText = {
    main: '{{char}} 正在和 {{user}} 私聊。按角色的口吻自然回复，不替对方发言。',
    pp_group_scene: '群名「{{phoneGroupTitle}}」，用户是 {{user}}。扮演群内成员，不替用户发言。\n{{phoneGroupScene}}',
    pp_group_interaction: '优先让本轮被 @ 的人回应，其他人可自然接话。\n{{phoneGroupMentions}}',
    pp_group_members: '名单{{phoneGroupLock}}，锁定时只允许名单内成员发言。用正式姓名署名，各用自己的语言，默认用{{Language}}。\n{{phoneGroupMembers}}',
    pp_phone_pinned_memory: '置顶记忆\n{{phonePinnedMemory}}',
    sms_summary: '短信长期记忆\n{{phoneMemory}}\n<ChatHistory>',
    sms_history_end: '</ChatHistory>\n最近短信（从早到晚）\n{{phoneHistory}}',
    sms_format: '每条短信独占一行，不署名，不写旁白。文字用 <msg>正文</msg>，语音用 <voice>台词</voice>，照片用 <ima>画面描述</ima>。',
    pp_group_format: '每条气泡独占一行，姓名和冒号写在标签外。\n姓名：<msg>正文</msg>\n姓名：<voice>台词</voice>\n姓名：<ima>画面描述</ima>',
    pp_phone_stickers: '可从下方逐字选一条，单独发 <表情>描述</表情>。每轮最多一张。\n{{phoneStickers}}',
    sms_voice_elevenlabs: '语音可在 <voice> 台词中加入 [laughs] 或 [softly] 等声音标记。',
    sms_voice_minimax: '语音可在 <voice> 台词开头加一个情绪标记，如 [happy] 或 [calm]。',
    pp_phone_multilang: '用{{Language}}回复。外语文字、语音或照片在气泡内附简体中文译文，如 <msg>原文<i18n>译文</i18n></msg>。',
    pp_group_translation: '默认使用{{Language}}，例外成员用语为{{phoneGroupLanguages}}。外语文字、语音或照片在气泡内附中文译文，如 姓名：<msg>原文<i18n>译文</i18n></msg>。',
    sms_user_input: '【{{user}} 本轮发出的短信】\n<UserInput>\n{{phoneInput}}\n</UserInput>',
    pp_phone_recall: '要撤回时单独发 <撤回>原话</撤回>，不重复发送原话。',
    pp_phone_wallet: '需要时可给用户发 <转账>52 奶茶钱</转账> 或 <红包>8.88 祝福</红包>。金额为正，最多两位小数。',
    sms_thinking_rules: '正文前用 <thinking>简短的短信解读</thinking> 说明来信的语气。',
    pp_group_thinking: '全群只在正文前写一次 <thinking>简短的群聊解读</thinking>。',
    pp_phone_heart: '首条气泡前、解读后写 <心理话>没有说出口的心声</心理话>。',
    pp_group_heart: '首条气泡前、解读后写 <心理话>姓名：心声</心理话>，多名发言人共用一组标签，每人一行。',
};

const optional = new Set(['pp_phone_recall', 'pp_phone_wallet', 'sms_thinking_rules', 'pp_group_thinking',
    'pp_phone_heart', 'pp_group_heart', 'dialogueExamples']);
const automatic = new Set(['pp_phone_social', 'pp_phone_multilang', 'sms_translation', 'sms_voice_elevenlabs', 'sms_voice_minimax', 'pp_phone_stickers']);
const conditional = new Set(['pp_phone_pinned_memory', 'pp_group_translation']);

export function basicPhonePreset(bundle) {
    const preset = structuredClone(bundle);
    preset.extensions = { 'st-pocket-phone': {
        groupEntries: bundle.extensions['st-pocket-phone'].groupEntries,
        memoryPrompt: '用中文合并旧记忆和短信，保留重要事实、关系变化、约定和待办，只输出摘要。\n旧记忆\n{{phoneMemory}}\n短信\n{{phoneHistory}}',
    } };
    preset.prompts = preset.prompts.filter(p => p.system_prompt || Object.hasOwn(basicText, p.identifier));
    for (const p of preset.prompts) {
        p.content = basicText[p.identifier] ?? '';
        if (p.identifier === 'personaDescription') p.name = '用户人设';
    }
    // Tavern needs its default definitions, even when absent from the order.
    const ids = new Set(preset.prompts.map(p => p.identifier));
    for (const id of ['nsfw', 'jailbreak', 'enhanceDefinitions', 'personaDescription']) ids.delete(id);
    for (const group of preset.prompt_order) {
        group.order = group.order.filter(row => ids.has(row.identifier)).map(({ identifier }) =>
            identifier.startsWith('pp_group_')
                ? { identifier, enabled: false, groupEnabled: !optional.has(identifier) }
                : { identifier, enabled: !automatic.has(identifier) && !optional.has(identifier) });
        const card = group.order.findIndex(row => row.identifier === 'charDescription');
        group.order.splice(card, 0, { identifier: 'personaDescription', enabled: true });
    }
    return preset;
}

// Match stable identifiers. Preserve older layouts where memory/history lived
// in their own definitions, and personal presets with a custom input slot.
export function phoneRule(prompt, settings) {
    if (!prompt) return;
    const id = prompt.identifier;
    if (automatic.has(id)) return '自动';
    if (conditional.has(id)) return '联动';
    if (['chatHistory', 'sms_user_input', 'sms_summary', 'sms_history_end'].includes(id)) return '必需';
    if (id === 'sms_format') return '私聊必需';
    if (['pp_group_scene', 'pp_group_members', 'pp_group_interaction', 'pp_group_format'].includes(id)) return '群聊必需';
    // A second copy in a user-created entry must remain removable.
    for (const [macro] of String(prompt.content || '').matchAll(/{{\s*(?:phoneInput|phoneMemory|phoneHistory)\s*}}/g)) {
        const key = macro.replace(/\s/g, '');
        if (!settings?.prompts?.some(p => p.identifier !== id && p.content?.replace(/\s/g, '').includes(key))) return '必需';
    }
}

export function hasPhoneSlots(settings) {
    return settings?.prompts?.some(p => p.identifier === 'sms_user_input' || /{{\s*phoneInput\s*}}/.test(p.content));
}

function hasPair(text, tag) {
    return new RegExp('<' + tag + '>[\\s\\S]*?</' + tag + '>').test(text);
}

// Check only requirements already present in this version. Never rewrite or
// demand restoration of a user's pre-existing omissions on unrelated edits.
export function entryProblem(before, after, settings) {
    const rule = phoneRule(before, settings);
    if (!rule) return;
    const id = before.identifier;
    if (!after) return '不能删除' + rule + '条目';
    if (before.name && before.name !== after.name) return '请保留原条目名称';
    const quiet = p => !p.injection_trigger?.length || p.injection_trigger.includes('quiet');
    if (quiet(before) && !quiet(after)) return '请清空触发条件或勾选 Quiet，确保小手机能读取此条目';
    if (id === 'sms_user_input' && before.role === 'user' && after.role && after.role !== 'user') return '本轮短信请保留用户身份';
    if (before.marker) return;
    const old = before.content || '';
    const text = after.content || '';
    if (old.trim() && !text.trim()) return '请保留条目正文';
    const template = basicText[id === 'sms_translation' ? 'pp_phone_multilang' : id] || '';
    for (const [, key] of old.matchAll(/{{\s*(\w+)\s*}}/g)) {
        if (!['phoneInput','phoneMemory','phoneHistory'].includes(key) && !template.includes('{{' + key + '}}')) continue;
        if (!new RegExp('{{\\s*' + key + '\\s*}}').test(text)) return '请保留变量 {{' + key + '}}';
    }
    if (old.trimEnd().endsWith('<ChatHistory>') && !text.trimEnd().endsWith('<ChatHistory>')) return '请把 <ChatHistory> 放在条目末尾';
    if (old.trimStart().startsWith('</ChatHistory>') && !text.trimStart().startsWith('</ChatHistory>')) return '请把 </ChatHistory> 放在条目开头';
    const tags = { sms_format: ['msg','voice','ima'], pp_group_format: ['msg','voice','ima'], pp_phone_stickers: ['表情'],
        pp_phone_multilang: ['i18n'], sms_translation: ['i18n'], pp_group_translation: ['i18n'] };
    for (const tag of tags[id] || []) {
        if (hasPair(old, tag) && !hasPair(text, tag)) return '请保留成对的 <' + tag + '>…</' + tag + '>';
    }
    const signature = /[^\s<>：:]+[：:]\s*<msg>/;
    if (id === 'pp_group_format' && signature.test(old) && !signature.test(text)) return '请保留群聊署名示例，如 姓名：<msg>正文</msg>';
}

export function presetProblem(before, after) {
    if (!hasPhoneSlots(before)) return;
    for (const prompt of before.prompts) {
        const rule = phoneRule(prompt, before);
        if (!rule) continue;
        const match = p => p.identifier === prompt.identifier;
        const problem = entryProblem(prompt, after.prompts.find(match), before);
        if (problem) return problem;
        for (const group of before.prompt_order || []) {
            const row = group.order.find(match);
            if (!row) continue;
            const next = after.prompt_order.find(g => g.character_id === group.character_id)?.order.filter(match);
            if (next?.length !== 1) return '请在每套排列中保留一份' + rule + '条目';
            const enabled = r => rule === '群聊必需' ? r.groupEnabled !== false : r.enabled;
            if (rule.endsWith('必需') && enabled(row) && !enabled(next[0])) return '不能关闭' + rule + '条目';
        }
    }
}
