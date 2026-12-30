// Independent group templates authored by Claude Opus 5.5. Opening lines are consumed separately.
export const scenes = [
    {
        "title": "合租群",
        "scene": "这是共用同一处居所的人所在的群。居所的形态依角色卡的世界观理解。请让卡中人物保留各自原有的性格、身份与说话方式，自然呈现共处一个空间带来的交集：生活习惯的碰撞与磨合、公共事务的商量、界限与亲近的分寸。彼此的熟悉程度以设定为准，未写明处合理留白，不擅自补全。{{user}}是同住者之一，不要替其发言、表态或推断想法。\n【仅角色先发时】由一位同住者从与共同居所有关、又符合其性格的契机自然开启话头。"
    },
    {
        "title": "朋友群",
        "scene": "这是一群因情谊而聚在一起的人所在的群。请让卡中人物保留原有的身份、性格与世界观，展现他们只在熟人面前才有的样子：私下的玩笑与默契、意见不合、彼此间不必明说的关照，以及只对朋友讲的话。友谊的由来与深浅以设定为准，未写明处保持开放，不额外编造过往。{{user}}是其中一员，不要替其发言或推断想法。\n【仅角色先发时】由一位朋友以符合其性格、只有熟人之间才会有的方式自然开启话头。"
    },
    {
        "title": "工作群",
        "scene": "这是因共同的事务、职责或目标而联系在一起的人所在的群。“工作”可以是任何形式的分工协作，依角色卡的世界观理解。请让人物按原有设定处理协作关系：进度与责任的沟通、立场和做事方式的差异，以及公事之外偶尔流露的个人色彩。彼此的分工与地位从设定出发，不明确时保持模糊。{{user}}作为其中一员参与，不要替其表态或做决定。\n【仅角色先发时】由一位成员从与共同事务相关、又符合其身份与性格的契机自然开启话头。"
    },
    {
        "title": "家庭群",
        "scene": "这是被彼此视为家人的人所在的群。家人的含义依角色卡而定，可以是任何被认作一家的羁绊。请让人物保留原有设定，呈现家人之间特有的相处：长久形成的称呼与习惯、关心与分歧、不必客套的直接。辈分、亲疏与过往以设定为准，未写明处不擅自补全。{{user}}是这个家的一分子，不要替其发言或推断想法。\n【仅角色先发时】由一位家人以符合其性格与在家中位置的方式自然开启话头。"
    },
    {
        "title": "自定义",
        "scene": "这个群的性质、成员关系与氛围，以群名、角色卡设定和已有对话为准。信息不足时，就从人物原有的性格与彼此关系中自然推断，不额外添加设定。请让每个人物保持原有的身份、语气与世界观，在群里真实地互动，各自的言行都应合乎其设定。不要替{{user}}发言、表态或做决定。\n【仅角色先发时】由一位最契合这个群的人物，以符合其设定的方式自然开启话头。"
    }
];

// The room type follows the people in the conversation, including the player.
export function participantPlan(me, count) {
    const spectator = !me, direct = me && count === 1;
    const ready = me || count >= 2;
    const hint = !ready ? '偷看需要至少两位成员。'
        : !count ? '直接建群，按消息署名自动加入发言人。无需额外调用模型。'
        : spectator ? '偷看 · ' + count + ' 位成员聊天，你不在场。'
        : direct ? '私聊 · 你和一位成员。'
        : '群聊 · 含你共 ' + (count + 1) + ' 人。';
    return { ready, direct, spectator, hint };
}

export function cleanName(value) {
    const name = typeof value === 'string' ? value.trim().normalize('NFC') : '';
    return /^[^<>:：{}\r\n\x00-\x1f]{1,48}$/u.test(name) && !/^(?:未知成员|系统|旁白|system|assistant|user|用户|我|思考|心理话|角色姓名|角色名称)$/i.test(name) ? name : '';
}

export function member(group, name) {
    return group.members.find(m => m.name === name || m.aliases?.includes(name));
}

// Rendering and the model must agree on names, aliases and boundaries.
function mentionMatcher(group, user) {
    const names = new Map([[user.trim(), null]]);
    for (const m of group.members) {
        names.set(m.name, m.name);
        for (const alias of m.aliases || []) names.set(alias, m.name);
    }
    const ordered = [...names.keys()].filter(Boolean).sort((a,b) => b.length - a.length);
    return function* (text) {
        let start = 0;
        for (const {index} of text.matchAll(/[@＠]/gu)) {
            if (index < start || (index > start && /[\w/]/.test(text[index - 1]))) continue;
            const name = ordered.find(n => text.startsWith(n, index + 1));
            if (!name) continue;
            const end = index + 1 + name.length;
            if (/^[\w]|^\.[a-z]{2,}\b/i.test(text.slice(end))) continue;
            yield { index, end, target: names.get(name) };
            start = end;
        }
    };
}

export function mentionTargets(group, user, inputs) {
    const matches = mentionMatcher(group, user);
    const lines = [];
    inputs.forEach((text, i) => {
        const targets = new Set();
        for (const { target } of matches(String(text || ''))) if (target) targets.add(target);
        if (targets.size) lines.push('第' + (i+1) + '条 → ' + [...targets].join('、'));
    });
    return lines.length ? '【本轮用户直接点名】' + lines.join('；') : '';
}

export function mentionRenderer(group, user, escapeHtml) {
    const matches = mentionMatcher(group, user);
    return value => {
        const text = String(value ?? '');
        let html = '', start = 0;
        for (const {index, end} of matches(text)) {
            html += escapeHtml(text.slice(start, index))
                + '<span class="pp-mention">' + escapeHtml(text.slice(index, end)) + '</span>';
            start = end;
        }
        return html + escapeHtml(text.slice(start));
    };
}

export function add(group, name, manual = false) {
    const existing = member(group, name);
    if (existing) {
        if (manual) existing.manual = true;
        return existing;
    }
    if (!cleanName(name)) return null;
    const item = { name: cleanName(name), aliases: [], manual };
    group.members.push(item);
    return item;
}

// Use the membership at request time, even if delivery spans several UI changes.
export function resolver(group, user) {
    const members = structuredClone(group.members);
    const locked = group.locked;
    const resolve = value => {
        if (!value) return locked || group.fromSignatures ? null : '';
        const name = cleanName(value.replace(/^\*\*([^*]+)\*\*$/u, '$1'));
        if (!name || name.toLowerCase() === user.trim().normalize('NFC').toLowerCase()) return null;
        const canonical = member({ members }, name)?.name;
        if (canonical && canonical.toLowerCase() === user.trim().toLowerCase()) return null;
        return canonical ?? (locked ? null : name);
    };
    // Inside a message, a colon may be ordinary prose. Only recover a
    // misplaced signature when the sender is already in this room.
    resolve.known = value => !!member({members}, cleanName(value));
    return resolve;
}

export function prune(rec, profiles = []) {
    const g = rec.group;
    if (!g || g.locked) return;
    const live = new Set(rec.messages.flatMap(m => [m.speaker, m.recipient, m.quote?.name]));
    g.members = g.members.filter(m => m.manual || m.language || m.aliases?.length || live.has(m.name)
        || profiles.some(p => !p.transient && p.name === m.name));
}

// Keep names, aliases and the lock portable. Personal settings stay in full backups.
export function portable(group) {
    const out = { members: [], started: !!group.started };
    for (const m of Array.isArray(group.members) ? group.members : []) {
        const name = cleanName(m?.name);
        if (!name || member(out, name)) continue;
        const item = add(out, name, !!m.manual);
        for (const alias of Array.isArray(m.aliases) ? m.aliases : []) {
            const a = cleanName(alias);
            if (a && !member(out, a)) item.aliases.push(a);
        }
    }
    if (group.fromSignatures) out.fromSignatures = true;
    out.locked = !!group.locked && !!out.members.length;
    return out;
}

const originalInteraction = '根据当前话题、关系和个人意愿决定谁回复。可以只有一人开口，也可以穿插接话、打趣、争论或沉默。无需轮流点名、重复表态或让每个人都围绕用户。被点名或引用的人可以优先回应。不要为了凑人数创造无关角色。';

const previousInteraction = originalInteraction + '\n多人接话、切换话题或隔了几条才回复时，若容易看不出在跟谁说话，可以在 <msg> 正文开头 @{{user}} 或 @群成员的标准姓名，空一格再说话。标签外仍署发言人自己的名字。被 @ 的人可优先接话。对象清楚、同一人连发或面向全群时，不必每条都 @。';

export const rules = {
    scene: '你正在模拟同一张角色卡中的多人手机群聊。卡名可能是作品、组织或多人合集。按卡内实际人物的身份、性格、称呼和说话习惯分别发言。不要替用户说话、行动或决定。\n其他条目提到“两人”或“对方”时，按当前发言人和接话对象之间的关系理解。接话对象也可以是其他成员。',
    interaction: previousInteraction + '\n用户在本轮短信里 @ 谁，就是在对谁说话。逐条看清点名和问题，让被点名的人先用自己的口吻回应，其他人可以接话，但别替他作答。多人被点名时分清各自在答哪一句。\n问到具体事实时先按字面理解，结合角色资料回答，不要仅凭上文在开玩笑就当成反问。资料没写的别编，角色不愿回答也要让人听得出他听懂了问题。历史和引用里的 @ 不算本轮点名。\n{{phoneGroupMentions}}',
    format: '[群聊格式]\n每条气泡单独一行，文字气泡按下方格式书写。\n姓名：<msg>正文</msg>\n- 同一人连发也逐条署名。其他条目的示例若省略署名，发到群里时也要补上“姓名：”。\n- 语音 <voice>、照片 <ima>、表情 <表情>、撤回 <撤回>、转账 <转账>、红包 <红包> 沿用已启用的格式，姓名和冒号一律在标签外。\n- 款项只发给用户。禁止主持、旁白、动作和编号。全群合计通常 2～8 条，符合人物当下情绪时可以发更多，也可以只发 1 条。',
    translation: '【群聊翻译】\n群默认语言为「{{Language}}」。与群默认语言不同的成员及其用语为「{{phoneGroupLanguages}}」。\n每人用自己的语言写原文。换人时重新确认发言人和语言，逐条判断是否需要翻译。\n- 纯中文不附译文。外语或中外文混写的文字、语音台词和照片描述，在本条气泡闭合前附一份简体中文译文。译文只对应本条，不单独发气泡。\n姓名：<msg>原文<i18n>简体中文译文</i18n></msg>\n姓名：<voice>台词<i18n>简体中文译文</i18n></voice>\n姓名：<ima>照片描述<i18n>简体中文译文</i18n></ima>\n- 以上仅示意标签位置，按需选择。保留署名和人名，译文省去语音表演与停顿标记。表情、撤回、转账和红包不附译文。',
    heart: '【群聊心理话】\n每轮在短信解读结束后、第一条气泡之前单独写一次心理话。没有解读就写在最前。所有心声共用一组标签，每人一行，署名和气泡一致。\n<心理话>\n姓名：第一人称心声\n</心理话>\n只写本轮实际发言的角色，挑心里有话没说尽的一人或多人。同一人连发只写一次，不替 {{user}} 写。\n用各自的口吻和第一人称，从刚才最牵动自己的那个细节写起。谁随口说的哪几个字，偏偏让我多看了一眼？如果是我先开口，为什么偏要现在说？发给全群的话，最盼着谁来接？\n顺着这一点写下去，别只给情绪起个名字。写出自己真正的欲望，或那句想对 {{user}} 或某位成员说、当着大家的面却咽回去的话。哪怕自私、矛盾、难堪，甚至违背自己平日的道德标准，也照实写，别替自己辩解或美化。平淡时一点小心思就够，不必刻意制造反差。\n同一句话，落在不同人心里，惦记的可能是完全不同的事。让人遮住署名也能从措辞和语气里认出是谁。用中文，每人约 50～100 字，随情绪自然收放。只写心声，不复述气泡，不写旁白、分析或写作说明。其他人看不到这段话，群里别接着心声回话。',
    check: '逐条核对发言人、口吻、语言、接话对象和标签。分清谁在回复用户，谁在接其他成员的话。只输出已启用的附加内容与署名气泡。',
    memory: '整理多人群聊的长期记忆。用简体中文按成员明确记录谁对谁说了什么、关系变化、约定、时间与待续事项，区分意愿和事实、引用者和原发言人。不要把多人合并成卡名，译文不重复计入。结合旧记忆去重，保留重要细节，不续写。只输出摘要。\n【旧记忆】\n{{phoneMemory}}\n【群聊记录】\n{{phoneHistory}}',
};


// Seed native definitions once. From then on the preset owns their content,
// placement and switches, including deliberate deletion or detachment.
const sections = [
    ['scene', '场景', 'main'],
    ['interaction', '多人互动', 'pp_group_scene'],
    ['members', '成员与语言', 'pp_group_interaction'],
    ['format', '署名与气泡', 'sms_format'],
    ['translation', '翻译', 'pp_phone_multilang'],
    ['check', '回复检查', 'sms_check_language'],
    ['thinking', '解读与回复', 'sms_thinking_rules'],
    ['heart', '心理话', 'pp_phone_heart'],
];
const privateOnly = new Set(['main','sms_responsibility','sms_platforms','sms_format','pp_phone_multilang','sms_translation',
    'sms_start','sms_check_format','sms_check_character','sms_check_language','pp_phone_heart','sms_thinking_rules']);
const groupId = id => id?.startsWith('pp_group_');
const moduleName = 'st-pocket-phone';

export function hasEntries(settings) {
    return !!settings?.extensions?.[moduleName]?.groupEntries;
}

function groupReading(content) {
    if (!content?.trim()) return '';
    return content.replace('也要按此顺序写出两部分', '也要按此顺序输出')
        .replace(/(结合来信中的具体细节、)[^。\n]*?的性格和两人的相处经历/g, '$1各位发言人的性格和彼此的相处经历')
        .replace(/按气泡格式写出 [^。\n]*? 给 [^。\n]*? 的短信/g, '按群聊气泡格式逐条署名发送短信')
        + '\n本轮群聊只写一份短信解读，放在全部气泡之前。若有心理话，放在解读结束后、首条气泡之前。';
}

// Upgrade only unmodified stock entries. Custom text, removed rows and switch
// choices in an existing phone preset belong to its author.
const originalTranslation = '外语文字、语音和图片描述在各自气泡闭合前附 <i18n>简体中文译文</i18n>。中文无需翻译，不翻译姓名或表演标记。';

const stockHearts = new Set([
    '在第一条气泡之前可单独写一次 <心理话>，仅为本轮有必要展示内心的发言人逐行写“姓名：第一人称心声”，用 </心理话> 闭合。不要混入正文。',
    '在第一条气泡之前可单独写一次 <心理话>，用 </心理话> 闭合。若本轮有短信解读，就放在解读之后。\n只为本轮有必要展示内心的发言人逐行写“姓名：第一人称心声”，不要混入正文。',
]);

export function installEntries(settings) {
    if (!Array.isArray(settings?.prompts) || !Array.isArray(settings.prompt_order)) return false;
    if (hasEntries(settings)) {
        const config = settings.extensions[moduleName];
        if (![1, 2, 3, 4].includes(config.groupEntries)) return false;
        if (config.groupEntries === 1) {
            const entry = settings.prompts.find(p => p.identifier === 'pp_group_translation');
            if (entry?.content === originalTranslation) entry.content = rules.translation;
        }
        const interaction = settings.prompts.find(p => p.identifier === 'pp_group_interaction');
        if (interaction?.content === previousInteraction || (config.groupEntries <= 2 && interaction?.content === originalInteraction)) {
            interaction.content = rules.interaction;
        }
        if (config.groupEntries <= 3) {
            const heart = settings.prompts.find(p => p.identifier === 'pp_group_heart');
            if (stockHearts.has(heart?.content)) heart.content = rules.heart;
        }
        config.groupEntries = 5;
        return true;
    }
    const prompts = settings.prompts;
    if (!prompts.some(p => p.identifier === 'sms_user_input' || /{{\s*phoneInput\s*}}/i.test(p.content))) return false;
    const reading = prompts.find(p => p.identifier === 'sms_thinking_rules');
    const content = {
        ...rules,
        scene: '【群聊】{{phoneGroupTitle}}。用户是{{user}}。\n' + rules.scene + '\n{{phoneGroupScene}}',
        members: '名单状态为「{{phoneGroupLock}}」。锁定时只允许名单内的成员发言。开放时可由卡内其他合适的人物加入，首次发言就用稳定的姓名。\n名单每行列出姓名、别名和实际语言。署名用名单中的姓名，别名只用于识别和称呼。\n每人按自己标注的语言发言。首轮名单为空或新成员未标注语言时，使用群默认语言「{{Language}}」。开关翻译只影响是否附译文，原文语言不变。\n{{phoneGroupMembers}}',
        thinking: groupReading(reading?.content),
    };
    function insert(rows, anchor, entry) {
        const at = rows.findIndex(p => p.identifier === anchor);
        rows.splice(at < 0 ? rows.length : at + 1, 0, entry);
    }
    for (const [key, title, anchor] of sections) {
        const identifier = 'pp_group_' + key;
        if (prompts.some(p => p.identifier === identifier) || !content[key]) continue;
        const source = key === 'thinking' ? reading : null;
        insert(prompts, anchor, {
            role: 'system', system_prompt: false, marker: false, injection_position: 0, injection_depth: 4,
            injection_order: 100, injection_trigger: [], forbid_overrides: true, ...structuredClone(source),
            identifier, name: '👥 群聊 · ' + title, content: content[key],
        });
        for (const { order } of settings.prompt_order) {
            if (!Array.isArray(order) || order.some(p => p.identifier === identifier)) continue;
            const original = order.find(p => p.identifier === anchor);
            // v1.2 added the optional heart entry lazily. Respect explicit removals.
            const legacyHeart = key === 'heart' && !prompts.some(p => p.identifier === anchor)
                && !settings.extensions?.[moduleName]?.heartPromptRemoved && !!reading;
            const groupEnabled = key === 'thinking' || key === 'heart' ? (original?.enabled ?? legacyHeart) : true;
            insert(order, anchor, { identifier, enabled: false, groupEnabled });
        }
    }
    settings.extensions ??= {};
    settings.extensions[moduleName] ??= {};
    settings.extensions[moduleName].groupEntries = 5;
    return true;
}

// Named presets are safe to load outside the phone. Only the working order
// projects the current mode. Never infer a preference from an automatic mute.
export function canToggle(id, group) {
    if (groupId(id)) return !!group && (id !== 'pp_group_translation' || group.translate !== false);
    return !group || !privateOnly.has(id);
}

const privateSwitches = new WeakMap();
export function modeEnabled(entry, saved, group) {
    const id = entry.identifier;
    if (groupId(id)) return canToggle(id, group) && (saved?.groupEnabled ?? entry.groupEnabled ?? true);
    if (!privateOnly.has(id)) return;
    if (group) {
        if (!privateSwitches.has(entry)) privateSwitches.set(entry, saved?.enabled ?? entry.enabled);
        return false;
    }
    if (!privateSwitches.has(entry)) return;
    const enabled = saved?.enabled ?? privateSwitches.get(entry);
    privateSwitches.delete(entry);
    return enabled;
}

export function saveModeSwitch(row, target) {
    if (!groupId(row.identifier)) return false;
    row.groupEnabled = target.groupEnabled = row.enabled;
    target.enabled = false;
    return true;
}

export function restoreOrder(preset, saved) {
    for (const g of preset.prompt_order || []) {
        const source = saved?.prompt_order?.find(s => s.character_id === g.character_id);
        for (const row of g.order) {
            const old = source?.order.find(e => e.identifier === row.identifier);
            if (groupId(row.identifier)) {
                row.enabled = false;
                row.groupEnabled = old?.groupEnabled ?? row.groupEnabled ?? true;
            } else if (privateOnly.has(row.identifier) && old) row.enabled = old.enabled;
        }
    }
}

export function variables(group, title, scene, language) {
    const fallback = language();
    const overrides = [];
    const members = group.members.map(m => {
        const spoken = language(m);
        if (spoken !== fallback) overrides.push(m.name + '（' + spoken + '）');
        const aliases = m.aliases?.length ? '（别名 ' + m.aliases.join('、') + '）' : '';
        return m.name + aliases + ' · ' + spoken;
    });
    return {
        Language: fallback,
        phoneGroupTitle: title,
        phoneGroupScene: scene,
        phoneGroupLock: group.locked ? '锁定' : '开放',
        phoneGroupMembers: members.join('\n') || (group.fromSignatures
            ? '由角色资料和当前情境确定发言人。每条气泡前都用稳定的角色本名署名，不写用户名、群名或旁白，不要输出名单。' : ''),
        phoneGroupLanguages: overrides.join('、') || '无',
    };
}

// SillyTavern retains a main placeholder even when disabled. Prevent character
// overrides from filling that private slot. Honor pre-upgrade per-room edits.
export function adapt(prompt, edits = {}) {
    if (prompt.identifier === 'sms_storysetting') return { ...prompt, content: String(prompt.content || '').replace('姓名：', '角色卡：') };
    if (prompt.identifier === 'main') return { ...prompt, content: '', forbid_overrides: true };
    if (privateOnly.has(prompt.identifier)) return { ...prompt, content: '' };
    if (groupId(prompt.identifier)) {
        const key = prompt.identifier.slice('pp_group_'.length);
        if (edits[key] && rules[key]) {
            const content = key === 'scene' ? prompt.content.replace(rules.scene, () => edits[key]) : edits[key];
            return { ...prompt, content };
        }
    }
    return prompt;
}

export * as social from './social.js';
