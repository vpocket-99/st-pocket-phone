// A branch has no Tavern chat ID. Its background, notes, summaries and SMS
// are stored together, including the exact messages covered by each summary.
// Keep the relationship in the editable scene, never in a scripted SMS.
const continuity = '若已有设定与这个起点冲突，只调整两人的关系及由此直接牵动的经历，保留各自的身份、性格和所处的世界。联络方式顺应世界观。人设里写着的事，未必是 {{char}} 此刻知道的。此后以本窗口实际发生的事为准，关系可以变化，不要每轮回到起点。';

// Keep the opening rule editable and portable with the window. Only the
// marked line belongs at the end of a character-initiated first turn.
const openingMarker = '【仅角色先发时】';

export function sceneBackground(scene, openingLines = []) {
    return String(scene || '').split(/\r?\n/).filter(line => {
        if (!line.trimStart().startsWith(openingMarker)) return true;
        const instruction = line.trimStart().slice(openingMarker.length).trim();
        if (instruction) openingLines.push(instruction);
        return false;
    }).join('\n').trimEnd();
}

export const scenes = [
    {
        title: '陌生网友', icon: 'comment-dots',
        scene: [
            '{{char}} 与 {{user}} 刚刚认识，关系从这里开始。',
            openingMarker + '这是双方第一次交谈，请按人设自由开场。',
        ].join('\n\n'),
        opening: '',
    },
    {
        title: '异地网恋', icon: 'heart',
        scene: '{{char}} 与 {{user}} 已是恋人，因符合双方处境的缘故分隔两地，主要在线上相处。怎么相识、是否见过、相恋多久、何时能见面，都依已有设定和对话推演，不擅自补写共同往事。{{char}} 有自己的生活与心事。两人之间的熟悉感、想念或别扭怎样流露，甜一些还是淡一些，全由彼此的性情和当下的相处决定。\n\n' + continuity,
        opening: '',
    },
    {
        title: '匿名来信', icon: 'user-secret',
        scene: [
            '{{char}} 早已熟悉 {{user}}，却隐瞒真实身份，主动添加对方，装作初识的陌生网友。偏要接近此人与必须藏住自己，出自同一个合乎 {{char}} 处境与性格的原因。让熟悉感体现在选择上。从确有依据的了解里，挑一处对方在意、陌生人无从知道的东西，让它影响话题、取舍和分寸，本身不直接说出。每个字都要是陌生人说得出的。不假设对方展示过什么，不装作猜中隐私，也不安排险些说漏嘴。依据不足就留白，不编往事、对方的言行或性格。身份揭晓前，短信与附带解读都不点破身份或意图，不强求线索或被识破。',
            continuity,
            openingMarker + '从 {{char}} 自己有理由说起的事开口。{{char}} 很了解 {{user}}，把这份熟悉藏在选给对方的话里。心里知道对方在意什么，就自然照顾到那一点，省去自己怎么知道的解释。没有确切依据时，让熟悉感落在说话的分寸和留给对方接话的余地上，不替对方设定喜好。每句话都要让真正的陌生人也说得出口，不必留下任何破绽。{{user}} 尚未做过任何可供引用的事。不要编造来历、见闻或对方的言行来解释为什么会找上对方。去掉所有关于对方先做了什么的假设，这条私信仍须完整成立。',
        ].join('\n\n'),
        opening: '',
    },
    { title: '自定义', icon: 'pen', scene: '', opening: '' },
];

const firstMessage = '现在由 {{char}} 主动发出本窗口的第一条私信。按本支线的关系，以及 {{char}} 此刻的处境与个性自然开口，沿用已有的短信格式与语言。只写 {{char}} 自己的消息，不替 {{user}} 编造行为、动态或此前的对话，也不解释设定。';

export function memoryText(record, historyEnd = record.messages.length) {
    // Replaying an earlier turn must not reveal summaries from its future.
    const later = new Set(record.messages.slice(historyEnd).map(m => m.archivedIn).filter(Boolean));
    return (record.segments || []).filter(s => !later.has(s.id) && s.enabled !== false)
        .map(s => s.text).join('\n\n');
}

// Never run Tavern's chat builder or macro engine on an isolated conversation.
// Whitelist static card fields and phone variables. No chat overlays, world
// info, first message, author notes, variables or extension injections.
export function branchMessages({ prompts, order, card, user, data, scene, legacyPin = '' }) {
    const vars = {
        char: card.name, user: user.name, persona: user.description,
        description: card.description, personality: card.personality, mesExamples: card.mes_example,
        phoneInput: data.phoneInput, phoneHistory: data.phoneHistory,
        phonePinnedMemory: data.phonePinnedMemory, phoneMemory: data.phoneMemory,
        phoneStickers: data.phoneStickers, Language: data.Language,
    };
    const expandNames = text => String(text || '').replace(/{{(char|user)}}/gi, (_, k) => vars[k.toLowerCase()]);
    for (const k of ['persona', 'description', 'personality', 'mesExamples']) vars[k] = expandNames(vars[k]);
    const openingLines = [];
    vars.scenario = expandNames(sceneBackground(scene, openingLines));
    const markers = {
        charDescription: vars.description, charPersonality: vars.personality,
        dialogueExamples: vars.mesExamples, personaDescription: vars.persona,
    };
    const byId = new Map(prompts.map(p => [p.identifier, p]));
    const result = [];
    const used = new Set();
    for (const item of order) {
        if (!item.enabled) continue;
        const p = byId.get(item.identifier);
        if (!p || ['chatHistory', 'worldInfoBefore', 'worldInfoAfter', 'scenario'].includes(p.identifier)) continue;
        let content = String(p.content || '');
        // Omit just the empty SMS envelope. Retain personal additions, role and order.
        if (data.branchOpening && !p.marker) {
            content = content.replace(/【{{user}}\s*本轮发出的短信】\s*<UserInput>\s*{{\s*phoneInput\s*}}\s*<\/UserInput>/g, '{{phoneInput}}');
        }
        if (Object.hasOwn(markers, p.identifier)) content = markers[p.identifier];
        else if (p.marker) continue;
        else content = content.replace(/{{\s*([^{}]+?)\s*}}/g, (_, k) => {
            if (!Object.hasOwn(vars, k)) return '';
            used.add(k);
            return vars[k] || '';
        });
        if (!content?.trim()) continue;
        result.push({ role: ['user', 'assistant'].includes(p.role) ? p.role : 'system', content });
    }
    if (!used.has('phoneInput')) throw new Error('missing phoneInput');
    const context = [
        '【独立小手机支线】仅以本窗口的背景、记忆和短信为准。角色卡提供身份和性格，若关系或经历有冲突，以本支线为准。不要替对方发言。',
        vars.scenario,
        legacyPin,
        !used.has('phoneMemory') && vars.phoneMemory,
        !used.has('phoneHistory') && vars.phoneHistory,
    ].filter(Boolean).join('\n\n');
    result.unshift({ role: 'system', content: context });
    if (data.branchOpening) {
        result.push({ role: 'user', content: expandNames([firstMessage, ...openingLines].join('\n\n')) });
    }
    return result;
}

const string = value => typeof value === 'string' ? value : '';
const time = value => Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000 ? value : 0;

// Individual exports are portable transcripts. Do not copy settings, chat
// bindings, local photo paths, payment capabilities or arbitrary extra fields.
function portableRecord(record) {
    if (!Array.isArray(record?.messages) || !string(record.title).trim()) throw new Error('invalid conversation');
    const segments = (record.segments ?? []).map(s => {
        if (!string(s.id) || !string(s.text).trim()) throw new Error('invalid memory');
        return { id: s.id, text: s.text, ts: time(s.ts), from: time(s.from), to: time(s.to), enabled: s.enabled !== false, review: s.review === true };
    });
    const ids = new Set(segments.map(s => s.id));
    if (ids.size !== segments.length) throw new Error('duplicate memory');
    const messages = record.messages.filter(m => m.role !== 'meta').map(m => {
        if (!['char', 'user', 'sticker', 'voice', 'photo'].includes(m.role) || typeof m.text !== 'string') throw new Error('invalid message');
        const row = { role: m.role, ts: time(m.ts), text: m.text };
        if (m.role === 'user' && m.stickerUrl) row.text = '[表情] ' + m.text;
        if (m.photoPath || string(m.photoSummary)) row.photoSummary = string(m.photoSummary) || '原图仅保存在原设备';
        if (m.quote && string(m.quote.text)) {
            row.quote = { text: m.quote.text, name: string(m.quote.name), user: string(m.quote.user), sourceId: string(m.quote.sourceId) };
        }
        for (const key of ['replyGroupId', 'quoteId', 'thinking', 'heart']) if (string(m[key])) row[key] = m[key];
        if (['hidden', 'seen', 'local', 'char'].includes(m.recall)) row.recall = m.recall;
        if (m.role === 'user' && m.pending === true) row.pending = true;
        if (ids.has(m.archivedIn)) row.archivedIn = m.archivedIn;
        return row;
    });
    return {
        title: record.title.trim(), scene: string(record.scene), pinnedMemory: string(record.pinnedMemory),
        updatedAt: time(record.updatedAt), messages, segments,
    };
}

export function exportThread(record, name, mainMemory = '') {
    const thread = portableRecord(record);
    // Once connected, the editable main summary supersedes the original segments.
    if (record.kind === 'linked' && record.mainChatId && thread.segments.length) {
        thread.segments = [];
        for (const m of thread.messages) {
            if (!m.archivedIn) continue;
            if (mainMemory) m.archivedIn = 'main-summary';
            else delete m.archivedIn;
        }
    }
    if (mainMemory) thread.segments.push({ id: 'main-summary', text: mainMemory, ts: 0 });
    return { type: 'st-pocket-phone-thread', version: 1, character: name, thread };
}

export function importThread(payload, id) {
    if (payload?.type !== 'st-pocket-phone-thread' || payload.version !== 1) throw new Error('invalid file');
    const thread = portableRecord(payload.thread);
    return { ...thread, id, title: thread.title + '（导入）', kind: 'branch', mainChatId: '' };
}
