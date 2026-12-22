import { scanWorldInfo } from './world-scan.js';
import * as Groups from './groups.js';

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
// Load only the main book and additional books assigned to this card. Using
// getWorldInfoPrompt here would also read the active Tavern chat and mutate
// its sticky/cooldown state, even for an independent phone conversation.
export async function branchLore({ card, user, data, settings, loadWorldInfo, getTokenCountAsync, getStringHash, maxContext, tags, onOverflow }) {
    const filename = card.avatar?.replace(/\.[^/.]+$/, '');
    const extra = settings.world_info?.charLore?.find(item => item.name === filename)?.extraBooks;
    const names = new Set([card.data?.extensions?.world, ...(extra || [])].filter(Boolean));
    if (!names.size) return;
    const entries = [];
    for (const world of names) {
        const book = await loadWorldInfo(world);
        if (!book?.entries) throw new Error('无法读取绑定的世界书「' + world + '」');
        for (const { uid, ...fields } of Object.values(book.entries)) entries.push({ uid, ...fields, world });
    }
    const history = data.scanHistory;
    const chat = history.map(({name, text}) => settings.world_info_include_names ? name + ': ' + text : text).reverse();
    // The history limit controls visible text. Timers still count the actual
    // SMS positions, including older messages that have been summarized.
    const messageCount = data.scanLength ?? chat.length;
    const namesOnly = text => String(text || '').replace(/{{\s*(char|user)\s*}}/gi, (_, k) => k.toLowerCase() === 'char' ? card.name : user.name);
    const globalScanData = {
        trigger: data.trigger || 'normal', personaDescription: namesOnly(user.description),
        characterDescription: namesOnly(card.description), characterPersonality: namesOnly(card.personality),
        scenario: namesOnly(sceneBackground(data.branch.scene)),
        characterDepthPrompt: namesOnly(card.data?.extensions?.depth_prompt?.prompt),
        creatorNotes: namesOnly(card.data?.creator_notes),
    };
    // Never call Tavern substituteParams here. Its message and variable
    // macros are bound to the open main chat.
    const macros = {
        char: card.name, user: user.name, persona: globalScanData.personaDescription,
        description: globalScanData.characterDescription, personality: globalScanData.characterPersonality,
        scenario: globalScanData.scenario, lastmessage: history.at(-1)?.text,
        lastusermessage: history.findLast(m => m.user)?.text, lastcharmessage: history.findLast(m => !m.user)?.text,
        lastmessageid: messageCount - 1,
    };
    const substituteParams = text => String(text || '').replace(/{{\s*([^{}]+?)\s*}}/g, (_, name) => {
        const key = name.toLowerCase();
        return Object.hasOwn(macros, key) ? macros[key] ?? '' : '';
    });
    const metadata = { timedWorldInfo: structuredClone(data.previousEffects) };
    const result = await scanWorldInfo({ entries, settings, chat, messageCount, filename, tags, maxContext, getTokenCountAsync,
        getStringHash, substituteParams, globalScanData, chat_metadata: metadata, onOverflow });
    return { ...result, effects: metadata.timedWorldInfo };
}

// Split only the history portion of a prompt when an entry requires a
// specific depth/role. The current user input counts as the newest turn.
function insertDepth(messages, lore, lines, historyIndex, hasInput) {
    if (!lore?.WIDepthEntries?.length) return;
    const history = lines.join('\n');
    const row = messages[historyIndex];
    const start = history && row ? row.content.indexOf(history) : -1;
    let offset = 0;
    const parts = [];
    for (const { depth = 4, role, entries } of [...lore.WIDepthEntries].sort((a,b) => b.depth - a.depth)) {
        const item = { role: ['system','user','assistant'][role] || 'system', content: entries.join('\n') };
        if (depth === 0) { messages.push(item); continue; }
        if (start < 0) {
            const lastUser = messages.findLastIndex(m => m.role === 'user');
            messages.splice(lastUser < 0 ? messages.length : lastUser, 0, item);
            continue;
        }
        const n = Math.min(lines.length, Math.max(0, lines.length + Number(hasInput) - depth));
        const end = start + lines.slice(0,n).join('\n').length;
        const content = row.content.slice(offset,end);
        if (content.trim()) parts.push({role: row.role, content});
        parts.push(item);
        offset = end;
    }
    if (parts.length) {
        const content = row.content.slice(offset);
        if (content.trim()) parts.push({role: row.role, content});
        messages.splice(historyIndex, 1, ...parts);
    }
}

export function branchMessages({ prompts, order, card, user, data, scene, legacyPin = '' }) {
    const vars = {
        char: card.name, user: user.name, persona: user.description,
        description: card.description, personality: card.personality, mesExamples: card.mes_example,
        phoneInput: data.phoneInput, phoneHistory: data.phoneHistory,
        phonePinnedMemory: data.phonePinnedMemory, phoneMemory: data.phoneMemory,
        phoneStickers: data.phoneStickers, Language: data.Language,
        phoneGroupTitle: data.phoneGroupTitle, phoneGroupScene: data.phoneGroupScene,
        phoneGroupMembers: data.phoneGroupMembers, phoneGroupLock: data.phoneGroupLock,
        phoneGroupLanguages: data.phoneGroupLanguages, phoneGroupMentions: data.phoneGroupMentions,
    };
    const expandNames = text => String(text || '').replace(/{{(char|user)}}/gi, (_, k) => vars[k.toLowerCase()]);
    for (const k of ['persona', 'description', 'personality', 'mesExamples']) vars[k] = expandNames(vars[k]);
    const openingLines = [];
    vars.scenario = expandNames(sceneBackground(scene, openingLines));
    const lore = data.lore;
    const examples = position => lore?.EMEntries.filter(e => e.position === position).map(e => e.content) || [];
    const format = text => text && data.wiFormat?.trim() ? data.wiFormat.replaceAll('{0}', () => text) : text;
    const markers = {
        worldInfoBefore: format(lore?.worldInfoBefore), worldInfoAfter: format(lore?.worldInfoAfter),
        charDescription: vars.description, charPersonality: vars.personality,
        dialogueExamples: [...examples(0),vars.mesExamples,...examples(1)].filter(Boolean).join('\n'), personaDescription: vars.persona,
    };
    const byId = new Map(prompts.map(p => [p.identifier, p]));
    const result = [];
    const used = new Set();
    let historyIndex = -1;
    for (const item of order) {
        if (!item.enabled) continue;
        const p = byId.get(item.identifier);
        if (!p || ['chatHistory', 'scenario'].includes(p.identifier)) continue;
        let content = String(p.content || '');
        // Omit just the empty SMS envelope. Retain personal additions, role and order.
        if (data.branchOpening && !p.marker) {
            content = content.replace(/【{{user}}\s*本轮发出的短信】\s*<UserInput>\s*{{\s*phoneInput\s*}}\s*<\/UserInput>/g, '{{phoneInput}}');
        }
        if (Object.hasOwn(markers, p.identifier)) content = markers[p.identifier];
        else if (p.marker) continue;
        else content = content.replace(/{{\s*([^{}]+?)\s*}}/g, (_, k) => {
            if (k.startsWith('outlet::')) {
                const outlet = lore?.outletEntries?.[k.slice(8).trim()];
                return Array.isArray(outlet) ? outlet.join('\n') : '';
            }
            if (k === 'phoneHistory') historyIndex = result.length;
            if (!Object.hasOwn(vars, k)) return '';
            used.add(k);
            return vars[k] || '';
        });
        if (!content?.trim()) continue;
        result.push({ role: ['user', 'assistant'].includes(p.role) ? p.role : 'system', content });
    }
    if (!used.has('phoneInput')) throw new Error('missing phoneInput');
    const context = [
        data.group ? '【独立群聊支线】以本窗口的关系、背景、记忆和短信为准。' : '【独立小手机支线】仅以本窗口的背景、记忆和短信为准。角色卡提供身份和性格，若关系或经历有冲突，以本支线为准。不要替对方发言。',
        vars.scenario,
        ...(lore?.ANBeforeEntries || []),
        legacyPin,
        ...(lore?.ANAfterEntries || []),
        !used.has('phoneMemory') && vars.phoneMemory,
        !used.has('phoneHistory') && vars.phoneHistory,
    ].filter(Boolean).join('\n\n');
    result.unshift({ role: 'system', content: context });
    if (data.branchOpening) {
        result.push({ role: 'user', content: expandNames([data.group ? '由群内成员主动开场，按群聊格式署名，不编造用户此前的言行。' : firstMessage, ...openingLines].join('\n\n')) });
    }
    insertDepth(result, lore, data.historyLines || [], historyIndex + 1, !!data.phoneInput);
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
        if (record.group) {
            if (m.role !== 'user') row.speaker = Groups.cleanName(m.speaker) || '未知成员';
            if (m.role === 'user' && Groups.cleanName(m.recipient)) row.recipient = m.recipient;
        }
        if (m.role === 'user' && m.stickerUrl) row.text = '[表情] ' + m.text;
        if (m.photoPath || string(m.photoSummary)) row.photoSummary = string(m.photoSummary) || '原图仅保存在原设备';
        if (m.quote && string(m.quote.text)) {
            row.quote = { text: m.quote.text, ...(record.group ? { group: true } : {}), name: string(m.quote.name), user: string(m.quote.user), sourceId: string(m.quote.sourceId) };
        }
        for (const key of ['replyGroupId', 'quoteId', 'thinking', 'heart']) if (string(m[key])) row[key] = m[key];
        if (['hidden', 'seen', 'local', 'char'].includes(m.recall)) row.recall = m.recall;
        if (m.role === 'user' && m.typedVoice === true) row.typedVoice = true;
        if (m.role === 'user' && m.pending === true) row.pending = true;
        if (ids.has(m.archivedIn)) row.archivedIn = m.archivedIn;
        return row;
    });
    return {
        ...(record.group ? { group: Groups.portable(record.group) } : {}),
        title: record.title.trim(), scene: [string(record.scene), string(record.group?.supplement)].filter(Boolean).join('\n'), pinnedMemory: string(record.pinnedMemory),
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
