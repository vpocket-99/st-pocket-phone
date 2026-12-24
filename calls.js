// Calls share the SMS ledger. Every utterance is a separate history/summary
// unit. Only the terminal row is a card, and replay never executes an action.
export const prompts = {
    invite: `根据角色性格、双方关系和当前情境，自行决定是否给对方打电话。

不打电话时，照常回复短信。决定拨打时，在短信末尾单独一行写 {拨号}，也可以只输出 {拨号}。等对方接听后再开口。

示例
<msg>你在南门？我怎么没看见你。</msg>
{拨号}`,
    mode: `遵循人设、文风和前文。预设已开启的前置内容按原顺序保留。

【对方打来，等待你决定是否接听】
按你的性格和处境选择一种结果。接听后另起一行说话，拒接时可附一条短信，未接只写标记。

接听示例
{接听}
<通话>喂？你到哪儿了？</通话>

拒接示例
{拒接}
<msg>还在开会。怎么了？</msg>

未接示例
{未接}

【刚接通】
按你平时的习惯打招呼。对方已经先开口，就回应刚才那句话。电话已接通时不再写 {接听}。

示例 · 你打给对方，对方刚接起
<通话>喂？你说的南门，是有家花店的那个吗？</通话>

【通话中】
像平时打电话那样，顺着对方的话和当下发生的事自然往下说。说几句、在哪儿停，随角色的性格、情绪和话题变化，不限句数。但通常保持在2-3句，跟随角色的情绪可以只说一句，或者连说很多句。
把说出口的话写在 <通话>…</通话> 里。每次自然停顿、转折或接着问下一句话时，另起一行写一组新的 <通话>…</通话>。

示例 · 对方问「还在听吗？」
<通话>嗯，在听。</通话>

示例 · 对方说「我就在南门啊，怎么没看见你？」
<通话>我也在南门啊。</通话>
<通话>你旁边是不是有家花店？</通话>
<通话>哎，等会儿……我看见你了！</通话>

需要附译时，在每段原话后、</通话> 前写出对应的完整中文口语译文。
<通话>Wait, I see you. Turn around.<i18n>等一下，我看见你了。回头。</i18n></通话>

【结束通话】
决定挂断时，在最后另起一行写 {挂断}。
<通话>嗯，见面说。</通话>
{挂断}`,
    ambient: `大多数时候直接说话。只有语气明显变化、动作发出了对方能听见的动静，或需要通过声音暗示周围环境时，才补一句描述。

从听者的角度，用一句自然完整的中文写出听筒里传来的声音。不要只列音效名称。
先单独一行写 <声音>描述</声音>，再另起一行写 <通话>台词</通话>。

示例 · 对方问「你是不是已经到车站了？」
<声音>他那边响起了报站声，后半句话几乎被广播盖住了。</声音>
<通话>刚到。你在哪个出口？</通话>`,
};
export function preferences(saved = {}, preset) {
    if (!saved || typeof saved !== 'object') saved = {};
    const defaults = preset?.extensions?.['st-pocket-phone']?.callPrompts;
    const result = { incoming: 'natural', answer: 'natural', sounds: true, follow: true, ring: true, vibrate: true, ...saved };
    const present = v => typeof v === 'string' && v.trim();
    // Before the three-entry editor, users could override speech and ending separately.
    function modeOf(values) {
        if (present(values?.mode)) return values.mode;
        return [values?.speech, values?.ending].filter(present).join('\n');
    }
    for (const key of Object.keys(prompts)) {
        const read = values => key === 'mode' ? modeOf(values) : values?.[key];
        result[key] = [read(saved),read(defaults),prompts[key]].find(present);
    }
    return result;
}

export function invite(opts, input) {
    if (opts.incoming === 'off') return '';
    const requested = /(?:打|拨|来|回|通|接).{0,10}(?:电话|電[話话]|通话)|(?:电话|電話).{0,8}(?:打|回|联系)|call me|電話して|전화해/i.test(input);
    if (opts.incoming === 'asked' && (!requested || /(?:别|不要|不想|不用|不许|不方便).{0,8}(?:电话|通话)|don.t call/i.test(input))) return '';
    return opts.invite;
}

const muted = new Set(['sms_media','sms_style','sms_platforms','sms_start','sms_voice_elevenlabs',
    'sms_voice_minimax','pp_phone_stickers','pp_phone_wallet','pp_phone_recall']);
const replacements = {
    main: '{{char}} 与 {{user}} 处于电话情境中，是否接通以本轮事件为准。',
    sms_format: '通话模式下，短信气泡格式改为 <通话> 通话台词格式。',
    sms_user_input: '【本轮电话】\n{{phoneInput}}',
    pp_phone_multilang: '{{char}} 用{{Language}}通话。含外语或中外混用的台词，须附完整的简体中文口语译文，保留原有语气。\n<通话>原文<i18n>中文译文</i18n></通话>\n纯中文台词无需翻译。',
};
// Only substitute known transport-specific slots on the disposable request copy.
export function adapt(p) {
    const id = p.identifier;
    // Keep the preset's optional notes, their tags and their order intact.
    if (id === 'sms_responsibility' || id === 'sms_check_format') {
        return { ...p, content:String(p.content || '')
            .replaceAll('短信正文','电话台词').replaceAll('气泡里','电话里')
            .replace('［格式与媒体］','［通话节奏］')
            .replace('他应该发送多少个气泡？','{{char}} 这一轮会怎样接话？')
            .replace('使用emoji/表情包/语音等元素，是否过于频繁或者太少？','这轮话的长短和停顿处，是否像真实通话？') };
    }
    if (id === 'sms_check_wording' || id === 'sms_check_language') {
        return { ...p, content:String(p.content || '').replaceAll('短信', '通话') };
    }
    if (id === 'sms_user_input' && p.content?.includes('{{phoneInput}}')) {
        return { ...p, content:p.content.replace('【{{user}} 本轮发出的短信】','【本轮电话】') };
    }
    if (muted.has(id)) return { ...p, content: '' };
    const content = id === 'sms_translation' ? replacements.pp_phone_multilang : replacements[id];
    return typeof content === 'string' ? { ...p, content } : p;
}
export function instruction(kind, opts) {
    if (kind === 'follow') return '';
    return opts.sounds ? opts.mode + '\n\n' + opts.ambient : opts.mode;
}

// Normalize only sound markup. Never lift nested phone commands to the top level.
function soundTags(text) {
    return text.replace(/(?:<|＜|&lt;)\s*([/／]?)\s*声音\s*(?:>|＞|&gt;)/gi, (_,slash)=>slash ? '</声音>' : '<声音>')
        .replace(/(?:<|＜|&lt;)\s*[/／]?\s*声(?:音)?\s*(?:&g?t?)?$/i, '');
}

// Also used when reading a call saved before nested sounds were supported.
export function callLine(row) {
    if (row.role !== 'char' || row.callStart || row.status) return row;
    const sounds = new Set();
    function addNote(body) {
        const note = body.replace(/<\/?(?:声音|电话|通话|i18n)>/gi, '').trim();
        if (note) sounds.add(note);
        return '';
    }
    if (typeof row.sound === 'string') addNote(soundTags(row.sound));
    // Decode legacy markup for display/history only, never as executable actions.
    const text = soundTags(row.text || '')
        .replace(/(?:&lt;|＜)\s*([/／]?)\s*(通话|电话|i18n)\s*(?:&gt;|＞)/gi,
            (_,slash,tag)=>'<' + (slash ? '/' : '') + tag + '>')
        .replace(/^\s*\{(?:接听|未接|拒接)\}\s*(?=<通话>)/,'')
        .replace(/(<\/通话>)\s*\{挂断\}\s*$/,'$1')
        .replace(/<电话>\s*(?:接听|未接|拒接|挂断|拨打)\s*<\/电话>/g,'')
        .replace(/^[ \t]*\{(?:接听|未接|拒接|挂断|拨号|拨通电话)\}[ \t]*$/gm, '')
        .replace(/<\/通话>\s*(<i18n>[^<]*<\/i18n>)/gi, '$1</通话>')
        .replace(/<\/通话>\s*<通话>/g,'\n')
        .replace(/<声音>([\s\S]*?)<\/声音>/g, (_, body) => addNote(body))
        .replace(/<\/?(?:声音|通话|电话)>/g, '')
        .replace(/<i18n>([^<]*)$/i, '<i18n>$1</i18n>').trim();
    return { ...row, text, sound:[...sounds].join(' ') };
}

export function parseAnswer(clean, kind, opts) {
    clean = soundTags(clean.trim());
    // Commands are only actionable at the edges of a live response. Never
    // reinterpret a quoted example inside a message, subtitle or sound.
    const decision = /^(?:\{(接听|未接|拒接)\}|<电话>\s*(接听|未接|拒接)\s*<\/电话>)(?=\s|<|$)/.exec(clean);
    const action = decision?.[1] || decision?.[2];
    if (decision) clean = clean.slice(decision[0].length).trim();
    const end = /(?:^|\n|(?<=>))[ \t]*(?:\{挂断\}|<电话>\s*挂断\s*<\/电话>)$/.exec(clean);
    if (end) clean = clean.slice(0,end.index).trimEnd();
    // Some replies close the spoken line just before its subtitle.
    clean = clean.replace(/(<\/(?:通话|voice|msg)>)\s*(<i18n>[^<]*<\/i18n>)/gi, '$2$1');
    const parts = [], sms = [];
    let sound = '';
    const tokens = /<(电话|通话|声音|msg|voice|ima|表情|撤回|转账|红包)\s*>([\s\S]*?)<\/\1\s*>/gi;
    const rest = clean.replace(tokens, (all, tag, body) => {
        body = body.trim();
        if (tag === '声音' && opts.sounds) sound = body;
        else if (tag === 'msg') sms.push(body);
        else if (tag === '通话' || tag === 'voice') parts.push(body);
        return '';
    });
    const reply = sms[0] && callLine({ role:'char', text:sms[0] }).text;
    if (kind === 'follow') return { sms: reply };
    if (kind === 'dial' && opts.answer !== 'always' && ['拒接','未接'].includes(action)) {
        return { declined: action === '拒接' ? 'declined' : 'unanswered', sms: action === '拒接' ? reply : '' };
    }
    const hang = !!end && !/[<>]/.test(rest) && (!parts.length || !rest.trim());
    const plain = rest.replace(/<电话>[^<]*$/g,'').replace(/<(?!\/?i18n>)[^>]*>?/gi,'').trim();
    const text = (parts.length ? parts : sms).join('\n').trim() || plain;
    const line = callLine({role:'char',text,sound});
    return { hang, sound:opts.sounds ? line.sound : '', text:line.text };
}

export const outcomes = {
    ended:'通话结束', hung:'对方已挂断', interrupted:'通话中断', missed:'未接来电', rejected:'已拒接',
    declined:'对方已拒绝', unanswered:'无人接听', cancelled:'已取消', failed:'连接失败',
};
export function duration(ms) {
    const sec = Math.floor(Math.max(0, ms) / 1000);
    return [Math.floor(sec/3600) || null, Math.floor(sec/60)%60, sec%60].filter(n => n != null)
        .map(n => String(n).padStart(2,'0')).join(':');
}
export function terminal(start, status, now = Date.now()) {
    const elapsed = start.connected ? Math.max(0,now - start.connected) : 0;
    const label = outcomes[status] + (start.connected ? ' ' + duration(elapsed) : '');
    return { role:'char', callId:start.callId, incoming:start.incoming, status, elapsed, ts:now,
        text:'[' + label + ']', replyGroupId:start.callId + '-end' };
}
export function recover(rows) {
    const last = rows.at(-1);
    if (!last?.callId || last.status) return false;
    const start = rows.find(m => m.callId === last.callId && m.callStart);
    if (!start) return false;
    rows.push(terminal(start, 'interrupted', Math.max(last.ts, start.connected || 0)));
    return true;
}
export function copyFields(m, row) {
    if (typeof m.callId !== 'string' || !/^call-[\w-]+$/.test(m.callId)) return;
    row.callId = m.callId;
    if (m.callStart) row.callStart = true;
    if (m.incoming) row.incoming = true;
    if (Object.hasOwn(outcomes,m.status)) row.status = m.status;
    const line = callLine(m);
    row.text = line.text;
    if (line.sound && typeof line.sound === 'string') row.sound = line.sound;
    for (const key of ['elapsed','connected']) if (Number.isSafeInteger(m[key]) && m[key] >= 0) row[key] = m[key];
}

// Use the same boundaries for playback and the saved call. Never split a subtitle.
export function speechParts(text) {
    return String(text || '').split(/(?<=<\/i18n>)\s*(?=\S)|\n(?!\s*<i18n>)(?![^<]*<\/i18n>)/i)
        .flatMap(line => /<i18n>/i.test(line) ? [line] : line.split(/(?<=[。！？])(?=[^。！？…」』”’\s])/u))
        .filter(Boolean);
}

// Only progressively reveal speech after complete optional prefatory blocks.
// Unclosed reasoning, examples, stage directions and partial tags stay private.
export function streamingSpeech(raw) {
    let text = soundTags(raw.trimStart())
        .replace(/(?:＜|&lt;)\s*\/?\s*(?:声(?:音)?)?\s*(?:&g?t?)?$/i, '')
        .replace(/&l?t?$/i, '');
    while (true) {
        text = text.replace(/^(?:\{接听\}|<电话>\s*接听\s*<\/电话>)\s*/, '');
        const block = /^<(thinking|think|心理话|心里话|声音|analysis|reasoning)>[\s\S]*?<\/\1>\s*/i.exec(text);
        if (!block) break;
        text = text.slice(block[0].length);
    }
    text = text.replace(/<声音>[\s\S]*?<\/声音>/g, '');
    const parts = [];
    const speech = /<通话>([^<]*)(?:<\/通话>\s*)?(?:<i18n>([^<]*)(?:<\/i18n>\s*(?:<\/通话>)?)?)?\s*/iy;
    let line;
    while ((line = speech.exec(text))) {
        const original = line[1].trim(), translation = line[2]?.trim();
        if (original) parts.push(original + (translation ? '<i18n>'+translation+'</i18n>' : ''));
    }
    return parts.join('\n');
}
