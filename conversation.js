import { parsePayment, paymentText } from './wallet.js';
import { callLine } from './calls.js';

// Pure conversation rules shared by the extension and its offline tests.

export function isReply(m) {
    return m?.role === 'char' || m?.role === 'voice' || m?.role === 'photo' || m?.role === 'sticker';
}

// Derive labels from the SMS actually in this request. Nothing is persisted,
// so truncating the history gives its new first message a fresh date label.
export function phoneStamp(at, last, exact = false) {
    const now = new Date(Number(at));
    if (!(now.getTime() > 0)) return '';
    const previous = new Date(Number(last));
    const sameDay = previous.toDateString() === now.toDateString();
    if (sameDay && !exact && now >= previous && now - previous < 15 * 60000) return '';
    const pad = n => String(n).padStart(2, '0');
    const day = sameDay ? '' : `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} 周${'日一二三四五六'[now.getDay()]} `;
    return `[${day}${pad(now.getHours())}:${pad(now.getMinutes())}]`;
}

export function smsClock(messages) {
    const labels = new Map();
    let last, dayLabel;
    for (const message of messages) {
        const label = phoneStamp(message.ts, last);
        if (!label) continue;
        labels.set(message, label + ' ');
        if (label.includes(' 周')) dayLabel = label;
        last = message.ts;
    }
    return { labels, last, dayLabel };
}

export function asksForTime(text) {
    return /[几幾][点點](?!建议|建議|意见|意見|原因|要求|注意|钟?出发)|(?:现在|現在)(?:的)?(?:[时時][间間]|[几幾][时時])|今天(?:是)?(?:[几幾][号號月]|星期|周几|週幾|礼拜|日期)/u.test(text)
        || /\bwhat(?:'s| is)? (?:the )?(?:time|date)\b|今何時|何曜日|몇\s*시/iu.test(text);
}

export function recallSeenPercent(value) {
    if (typeof value === 'string' && value.trim()) value = Number(value);
    return Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 50;
}

// Decide once when the user recalls. A turn marks its inputs non-pending
// before assembling the request, so a late recall never rewrites that turn.
export function recallUserMessage(message, seenPercent, random = Math.random) {
    if (message?.role !== 'user' || message.recall) return false;
    message.recall = message.pending ? (random() * 100 < 100 - recallSeenPercent(seenPercent) ? 'hidden' : 'seen') : 'local';
    return true;
}

export function messageContent(message, includeCallSound = true) {
    const { role, quote } = message;
    if (message.callId) {
        if (message.callStart || message.status) return message.text;
        const {sound,text} = callLine(message);
        return '[电话] ' + (includeCallSound && sound ? '（' + sound + '）' : '') + text;
    }
    const text = role === 'char' && !message.payment ? cleanTextReply(message.text) : message.text;
    if (role === 'char' && message.recall === 'char') return `[已撤回] ${text}`;
    if (role === 'user') {
        if (message.recall === 'hidden') return '用户撤回了一条消息';
        const body = message.recipient ? '给' + message.recipient + ' ' + text : message.photoPath || message.photoSummary ? ['[照片]', photoDescription(message.photoSummary)].filter(Boolean).join(' ')
            : message.stickerUrl ? `[表情] ${text}`
            : message.typedVoice === true ? `[语音] ${text}` : text;
        if (message.recall === 'seen') return `用户撤回了一条消息：${body}`;
        return quote?.text ? `${quote.user || 'User'}回复${quote.group ? quote.name : ''}「${quote.text}」：${body}` : body;
    }
    if (role === 'sticker') return `[表情] ${text}`;
    if (role === 'photo') return `[照片] ${text}`;
    if (role === 'voice') return `[语音] ${plainSpeech(text)}`.trim();
    return text;
}

// Only known provider controls are disposable in ordinary SMS. plainSpeech
// intentionally drops arbitrary stage directions and is only for voice notes.
export const minimaxSound = /^(?:laughs|chuckle|coughs|clear-throat|groans|breath|pant|inhale|exhale|gasps|sniffs|sighs|snorts|burps|lip-smacking|humming|hissing|emm|sneezes)$/i;
export const elevenCue = /^(?:laughs|laughing|chuckles|sighs|whispers|whispering|whisper|softly|playfully|nervous|excited|worried|curious|frustrated|sorrowful|calm|mischievously|shouts|shouting|tired|clears throat|gasps|pause|short pause|long pause)$/i;
const typedEmotion = /^(?:happy|sad|angry|fearful|disgusted|surprised|fluent)$/i;

export function cleanTextReply(value) {
    const raw = String(value ?? '');
    const clean = raw.replace(/<#\d+(?:\.\d+)?#>|[(（][ \t]*([a-z-]+)[ \t]*[)）]|[\[［【][ \t]*([a-z-]+(?: [a-z-]+)?)[ \t]*[\]］】]/gi,
        (all, sound, cue, i) => {
            if (sound && !minimaxSound.test(sound)) return all;
            if (cue && !elevenCue.test(cue) && !minimaxSound.test(cue) && !typedEmotion.test(cue)) return all;
            return /[a-z0-9]/i.test(raw[i-1] || '') && /[a-z0-9]/i.test(raw[i+all.length] || '') ? ' ' : '';
        });
    if (clean === raw) return raw;
    return clean.replace(/[ \t]+/g, ' ').replace(/ *\n+ */g, '\n')
        .replace(/\s*(<\/?i18n>)\s*/gi, '$1').replace(/<i18n><\/i18n>/gi, '').trim();
}

// Both providers may emit multi-line directions, including an English cue
// nested inside a Chinese stage direction. Only the outer cue is interpreted.
export function mapVoiceDirections(text, map = () => ' ') {
    const source = String(text || '');
    const pairs = { '[': ']', '［': '］', '【': '】', '(': ')', '（': '）' };
    const stack = [];
    let start = 0, cursor = 0, result = '';
    for (const { 0: symbol, index } of source.matchAll(/[\[\]［］【】()（）]/gu)) {
        if (pairs[symbol]) {
            if (!stack.length) start = index;
            stack.push(pairs[symbol]);
        } else if (stack.at(-1) === symbol) {
            stack.pop();
            if (stack.length) continue;
            const parenthetical = source[start] === '(' || source[start] === '（';
            result += source.slice(cursor, start) + map(source.slice(start + 1, index).trim(), start, parenthetical);
            cursor = index + 1;
        }
    }
    return result + source.slice(cursor);
}

export function stripVoicePauses(text) {
    return text.replace(/<#\d+(?:\.\d+)?#>/g, ' ');
}

export function plainSpeech(text) {
    return stripVoicePauses(mapVoiceDirections(text)).replace(/[ \t]+/g, ' ').trim();
}

// The speech engine may stop on long utterances. These are playback boundaries
// only. Joining the segments always restores the complete text.
export function* speechSegments(text) {
    let pending = '';
    for (const symbol of text) {
        pending += symbol;
        if (/[。！？!?…\n]/u.test(symbol) || /\.\s$/u.test(pending)) {
            if (pending.trim()) {
                yield pending;
                pending = '';
            }
        } else if (pending.length >= 160) {
            const split = Math.max(pending.lastIndexOf(' '), pending.lastIndexOf('，'), pending.lastIndexOf('、'));
            const end = split > 0 ? split + 1 : pending.length;
            yield pending.slice(0, end);
            pending = pending.slice(end);
        }
    }
    if (pending) yield pending;
}

// Some models interleave translations after each phrase in a single voice note.
export function splitTranslation(text) {
    const translations = [];
    const original = String(text || '').replace(/<i18n>([\s\S]*?)<\/i18n>/gi, (_, part) => {
        if (part.trim()) translations.push(part.trim());
        return '\n';
    }).trim();
    return { original, translation: translations.join('\n') };
}

export function spokenLanguage(text, language) {
    if (/[ぁ-ヿ]/u.test(text)) return 'ja-JP';
    if (/[가-힣]/u.test(text)) return 'ko-KR';
    if (/[\u3400-\u9fff]/u.test(text)) return language === 'yue' ? 'zh-HK' : 'zh-CN';
    if (/[а-яё]/iu.test(text)) return 'ru-RU';
    return ({ fr: 'fr-FR', de: 'de-DE', es: 'es-ES' })[language] || 'en-US';
}

// Target time between two visible replies. A caption, translation or voice
// direction isn't extra typing, and long messages shouldn't stall the queue.
export function randomBubbleGapMs(bubble, previousSpeaker) {
    const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
    const handoff = previousSpeaker && bubble.speaker && previousSpeaker !== bubble.speaker
        ? between(350, 800) : 0;
    if (bubble.recall) return handoff + between(1100, 2200);
    if (bubble.role === 'sticker') return handoff + between(1100, 2100);
    if (bubble.role === 'photo') return handoff + between(1900, 3600);
    if (bubble.payment) return handoff + between(2200, 3900);

    const voice = bubble.role === 'voice';
    const { original } = splitTranslation(bubble.text);
    const text = voice ? plainSpeech(original) : original;
    let length = 0;
    for (const ch of text) {
        if (/\s/u.test(ch)) continue;
        // Alphabetic scripts generally need more letters for the same phrase.
        length += /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(ch) ? 1 : 0.5;
        if (length >= 28) break;
    }
    const extra = Math.max(0, length - 3);
    const base = voice ? 2150 + 130 * Math.min(14, extra) : 1250 + 100 * Math.min(25, extra);
    return handoff + base + between(0, 1200);
}

// One cancellable deadline per composer. Never revive sent drafts on a view change.
export function createIdleReply(onReady) {
    let timer;
    function cancel() {
        clearTimeout(timer);
        timer = undefined;
    }
    function start(seconds, thread) {
        cancel();
        timer = setTimeout(() => {
            timer = undefined;
            onReady(thread);
        }, seconds * 1000);
    }
    return { start, cancel, get running() { return timer !== undefined; } };
}

const PP_THINK_TAG_NAMES = [
    'think', 'thinking', 'thought', 'reasoning', 'reason',
    'redacted_reasoning', 'chain_of_thought', 'cot', 'analysis',
    'scratchpad', 'inner_monologue', 'reflection',
];

/**
 * 统计一段文本里未闭合的思维开标签深度（>0 表示仍在思维块内）。
 * 思维里举例写的 <msg> 不应降低深度。
 */
function unclosedThinkDepth(text) {
    const re = new RegExp(`</?(?:${PP_THINK_TAG_NAMES.join('|')})\\b[^>]*>`, 'gi');
    let depth = 0;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
        if (m[0].startsWith('</')) depth = Math.max(0, depth - 1);
        else depth += 1;
    }
    return depth;
}

/**
 * 查找「独立成行」的尾部短信气泡区起点。
 * 行内举例（如：请使用 <msg>…</msg>）不会算作气泡区。
 * @returns {number} 起点下标；没有则 -1
 */
function findTrailingBubbleRegionStart(text, group) {
    const s = String(text || '');
    const re = group ? /(?:^|\n)[ \t]*(?:[^<>\n：:]{1,48}[：:][ \t]*)?<(msg|voice|ima|表情|sticker|转账|红包|撤回|recall)(?=[\s>])[^>]*>[\s\S]*?<\/\1>/gi : /(?:^|\n)[ \t]*<(msg|voice|ima|表情|sticker|转账|红包|撤回|recall)(?=[\s>])[^>]*>[\s\S]*?<\/\1>/gi;
    /** @type {{ index: number, end: number }[]} */
    const hits = [];
    let m;
    while ((m = re.exec(s)) !== null) {
        const rawIdx = m.index;
        const lead = m[0].match(/^\n/);
        const index = lead ? rawIdx + 1 : rawIdx;
        hits.push({ index, end: rawIdx + m[0].length });
    }
    if (!hits.length) return -1;

    let endPos = s.length;
    let i = hits.length - 1;
    while (i >= 0) {
        const after = s.slice(hits[i].end, endPos);
        if (after.trim() !== '') break;
        endPos = hits[i].index;
        i -= 1;
    }
    const first = i + 1;
    if (first >= hits.length) return -1;
    return hits[first].index;
}

/**
 * 从模型原文里抽出「预设要求的」思维链标签，并返回洗净后的可见正文。
 * 注意：不要把 API 原生 reasoning_content 混进来（那是另一路）。
 * 未闭合思维块时，不会因为块内举例写的 <msg> 而被截断；只在「独立成行」的尾部气泡前结束。
 * @param {string} raw
 * @param {{ allowUnclosed?: boolean, group?: boolean }} [opts]
 * @returns {{ clean: string, thinking: string }}
 */
export function extractThinkingFromText(raw, opts = {}) {
    const allowUnclosed = opts.allowUnclosed !== false;
    let text = String(raw || '');
    /** @type {string[]} */
    const parts = [];
    const pushPart = (body) => {
        const t = String(body || '')
            .replace(/^[\s\u200b]+|[\s\u200b]+$/g, '')
            .trim();
        if (t) parts.push(t);
    };

    const closeAlt = PP_THINK_TAG_NAMES.join('|');
    for (const name of PP_THINK_TAG_NAMES) {
        const re = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:${closeAlt})>`, 'gi');
        text = text.replace(re, (_, body) => {
            pushPart(body);
            return '\n';
        });
    }

    // DeepSeek / 特殊分隔符（已闭合）
    text = text.replace(/<\|begin_of_thought\|>([\s\S]*?)<\|end_of_thought\|>/gi, (_, body) => {
        pushPart(body);
        return '\n';
    });
    text = text.replace(/<\|thinking\|>([\s\S]*?)(?:<\/thinking>|<\|\/thinking\|>|<\|end_thinking\|>)/gi, (_, body) => {
        pushPart(body);
        return '\n';
    });
    text = text.replace(/◁think▷([\s\S]*?)◁\/think▷/gi, (_, body) => {
        pushPart(body);
        return '\n';
    });
    text = text.replace(/\[THINK\]([\s\S]*?)\[\/THINK\]/gi, (_, body) => {
        pushPart(body);
        return '\n';
    });

    // 方括号 / 中文包裹
    text = text.replace(/\[(?:thinking|thought|reasoning|think|cot|分析|思考|推理|思维链)\]([\s\S]*?)\[\/(?:thinking|thought|reasoning|think|cot|分析|思考|推理|思维链)\]/gi, (_, body) => {
        pushPart(body);
        return '\n';
    });
    text = text.replace(/【(?:思考|思维链|推理|内心独白)】([\s\S]*?)【\/(?:思考|思维链|推理|内心独白)】/g, (_, body) => {
        pushPart(body);
        return '\n';
    });

    // markdown fence
    text = text.replace(/```(?:thinking|thought|reasoning|reason|analysis|think|cot|scratchpad)[^\n]*\n([\s\S]*?)```/gi, (_, body) => {
        pushPart(body);
        return '\n';
    });

    if (allowUnclosed) {
        // markdown 标题思维块：只在「独立成行」气泡前结束
        text = text.replace(/(?:^|\n)#{1,3}\s*(?:thinking|thought|reasoning|analysis|思考|推理|思维链)\s*\n([\s\S]*?)(?=\n#{1,3}\s|(?:\r?\n)[ \t]*<(?:msg|voice|ima|表情|sticker|转账|红包|撤回|recall)(?=[\s>])|$)/gi, (_, body) => {
            pushPart(body);
            return '\n';
        });

        // 未闭合 XML 思维块：行内举例 <msg> 不截断；只切在成行气泡前
        const openThinkRe = new RegExp(`<(${closeAlt})\\b[^>]*>`, 'i');
        const openHit = text.match(openThinkRe);
        if (openHit && openHit.index != null) {
            const openIdx = openHit.index;
            const bodyStart = openIdx + openHit[0].length;
            const after = text.slice(bodyStart);
            const trailRel = findTrailingBubbleRegionStart(after, opts.group);
            if (trailRel >= 0) {
                pushPart(after.slice(0, trailRel));
                text = `${text.slice(0, openIdx)}\n${after.slice(trailRel)}`;
            } else {
                pushPart(after);
                text = text.slice(0, openIdx);
            }
        }

        text = text.replace(/<\|begin_of_thought\|>([\s\S]*?)(?=(?:\r?\n)[ \t]*<(?:msg|voice|ima|表情|sticker|转账|红包|撤回|recall)(?=[\s>])|<\|end_of_thought\|>|$)/gi, (_, body) => {
            pushPart(body);
            return '\n';
        });

        // 终态再清残留标签
        text = text.replace(new RegExp(`</?(?:${closeAlt})\\b[^>]*>`, 'gi'), '');
        text = text.replace(/<\|(?:begin_of_thought|end_of_thought|thinking|\/thinking|end_thinking)\|>/gi, '');
        text = text.replace(/◁\/?think▷/gi, '');
        text = text.replace(/\[\/?(?:THINK|thinking|thought|reasoning|think|cot|分析|思考|推理|思维链)\]/gi, '');
    }

    return {
        clean: allowUnclosed ? text.replace(/\n{3,}/g, '\n\n').trim() : text,
        thinking: parts.join('\n\n').trim(),
    };
}

export function mergeThinkingParts(...chunks) {
    const seen = new Set();
    const out = [];
    for (const c of chunks) {
        const t = String(c || '').trim();
        if (!t || seen.has(t)) continue;
        seen.add(t);
        out.push(t);
    }
    return out.join('\n\n').trim();
}

// Start at a line boundary to avoid emitting inline examples. Once a tag is
// consumed the following tag can be adjacent, even in the same SSE chunk.
const BUBBLE = /(?:^|\n)[ \t]*(?:(?:語音訊息|语音消息|语音讯息|照片|圖片|图片|表情包?|贴图)[ \t]*[：:]?[ \t]*)?<(msg|voice|ima|表情|sticker|转账|红包|撤回|recall|电话)(?=[\s>])[^>]*>([\s\S]*?)<\/\1\s*>/i;

const GROUP_BUBBLE = /(?:^|\n)[ \t]*(?:([^<>\n：:]{1,48})[：:][ \t]*)?<(msg|voice|ima|表情|sticker|转账|红包|撤回|recall|电话)(?=[\s>])[^>]*>([\s\S]*?)<\/\2\s*>/i;

// Repair only at an explicit, signed line boundary, after hidden sections
// have been removed. Never let a malformed bubble absorb the next sender.
function repairGroupLines(text) {
    let open = '';
    return text.replace(/(^|\n)[ \t]*(?:\*\*)?([^<>\n：:*]{1,48}?)(?:\*\*)?[ \t]*[：:](?:\*\*)?[ \t]*(?:\r?\n[ \t]*)?(?=<(?:msg|voice|ima|表情|sticker|转账|红包|撤回|recall)\b|<(?:表情|转账|红包|撤回)>)|<\/?(?:msg|voice|ima)\b[^>]*>/gi,
        (all, line, name) => {
            if (name) {
                const close = open ? '</' + open + '>' : '';
                open = '';
                return close + line + name.trim() + '：';
            }
            const tag = all.match(/^<(\/?)(\w+)/);
            if (!tag[1]) open = tag[2];
            else if (tag[2].toLowerCase() === open.toLowerCase()) open = '';
            return all;
        });
}

function decodeBubble(tag, content) {
    const text = content.trim();
    if (!text) return null;
    if (tag === '撤回' || tag === 'recall') {
        const original = text.replace(/^<msg\s*>([\s\S]*)<\/msg\s*>$/i, '$1').trim();
        return original ? { role: 'char', text: original, recall: 'char' } : null;
    }
    if (tag === '红包' || tag === '转账') {
        const payment = parsePayment(tag, text);
        return payment ? { role: 'char', text: paymentText(payment, false), payment }
            : { role: 'char', text: '[' + tag + '] ' + text };
    }
    if (tag === '表情' || tag === 'sticker') {
        // Some clients escape the closing tag when copying Markdown.
        const meaning = text.replace(/\\$/, '').trim().replace(/\s+/g, ' ');
        return meaning ? { role: 'sticker', text: meaning } : null;
    }
    if (tag === 'msg') {
        const nested = text.match(/^<(voice|ima|转账|红包)>([\s\S]+)<\/\1>$/i);
        if (nested) return decodeBubble(nested[1].toLowerCase(), nested[2]);
    }
    return { role: tag === 'voice' ? 'voice' : tag === 'ima' ? 'photo' : 'char', text };
}

export function photoDescription(value) {
    const clean = String(value || '').replace(/<[^>]*>|[<>]/g, ' ').replace(/\s+/g, ' ').trim();
    return Array.from(clean).slice(0, 140).join('');
}

// A separate, invisible channel in the same completion. Remove it before
// interpreting thinking, message tags or plain-text fallback.
export function stripPhotoMemories(value, onPhoto) {
    return value.replace(/<photo_memory\b([^>]*)>([\s\S]*?)(<\/photo_memory\s*>|$)/gi, (_, attrs, text, closed) => {
        const id = Number(attrs.match(/\bid\s*=\s*["']?(\d+)/i)?.[1]);
        const description = photoDescription(text);
        if (closed && Number.isSafeInteger(id) && id > 0 && description) onPhoto?.(id, description);
        return '';
    }).replace(/<\/?photo_memory\b[^>]*(?:>|$)/gi, '');
}

export function createTagStreamParser(onBubble, onPhoto, resolveSpeaker, onTranslation, {taggedOnly=false, onHeart} = {}) {
    // A provider can send an adjacent <i18n> in a later chunk. Retain the
    // exact eligible bubble, never "the last visible message" (which could
    // belong to someone else after a rejected signature).
    let adjacent;
    function consumeTranslation() {
        if (!adjacent) return;
        const tail = /^\s*<i18n>([^<>]+)<\/i18n>/i.exec(buf);
        if (!tail) return;
        adjacent.text += tail[0].trim();
        buf = buf.slice(tail[0].length);
        onTranslation?.(adjacent);
        adjacent = undefined;
    }

    let speaker = '', sameLine = false;
    let matched = false, dialing = false, silent = false;
    let buf = '';
    let emitted = 0;
    let thinking = '';
    let heart = '';
    let social = '';
    let trailer = '';

    async function emit(bubble) {
        if (!bubble || dialing) return;
        if (bubble.role === 'char' && !bubble.payment) {
            bubble.text = cleanTextReply(bubble.text);
            if (!bubble.text) return;
        }
        if (resolveSpeaker) {
            if (speaker === null) return;
            bubble.speaker = speaker;
        }
        emitted += 1;
        if (resolveSpeaker) {
            adjacent = !bubble.payment && !bubble.recall && ['char','voice','photo'].includes(bubble.role)
                && !/<i18n>/i.test(bubble.text) ? bubble : undefined;
        }
        await onBubble(bubble);
    }

    async function emitMessage(tag, body) {
        if (tag === '电话') {
            if (!resolveSpeaker && body.trim() === '拨打') dialing = true;
            return;
        }
        // A preset may still wrap the whole reply in <msg>, including stickers or recalls.
        let start = 0;
        if (tag === 'msg') {
            for (const part of body.matchAll(/<(表情|sticker|撤回|recall)\s*>([\s\S]*?)<\/\1\s*>/gi)) {
                await emit(decodeBubble(tag, body.slice(start, part.index)));
                await emit(decodeBubble(part[1].toLowerCase(), part[2]));
                start = part.index + part[0].length;
            }
        }
        await emit(decodeBubble(tag, body.slice(start)));
    }

    async function drain(final) {
        // The supplement contains real SMS, thoughts and hearts. Quarantine it
        // before any of the public parsers see it, including on partial chunks.
        // Markers quoted inside a reading are examples, not deliveries.
        for (const hit of buf.matchAll(/<social(?=[\s>])|<(?:私聊|互聊)(?=[\s>])/gi)) {
            const prefix = buf.slice(0,hit.index);
            if (unclosedThinkDepth(prefix) || /<心[理里]话\s*>(?:(?!<\/心[理里]话\s*>)[\s\S])*$/u.test(prefix)
                || /<photo_memory\b(?:(?!<\/photo_memory>)[\s\S])*$/i.test(prefix)) continue;
            trailer = buf.slice(hit.index);
            buf = prefix;
            break;
        }
        // Never expose nested tags inside an unfinished summary across SSE chunks.
        if (!final && buf.toLowerCase().lastIndexOf('<photo_memory') > buf.toLowerCase().lastIndexOf('</photo_memory')) return;
        buf = stripPhotoMemories(buf, onPhoto);
        const extracted = extractThinkingFromText(buf, { allowUnclosed: final, group: !!resolveSpeaker });
        if (extracted.thinking) thinking = mergeThinkingParts(thinking, extracted.thinking);
        buf = extracted.clean;
        // Don't interpret an example inside an unfinished reading or monologue
        // as a sent SMS. Only the role's separate block belongs to this panel.
        if (!final && /<心[理里]话/.test(buf) && unclosedThinkDepth(buf)) return;
        const previousHeart = heart;
        buf = buf.replace(/<心[理里]话\s*>([\s\S]*?)<\/心[理里]话\s*>/g, (_, text) => {
            heart = mergeThinkingParts(heart, text);
            return '\n';
        });
        if (heart !== previousHeart) onHeart?.(heart);
        const opening = /<心[理里]话\s*>/.exec(buf);
        if (opening) {
            if (!final) return;
            const after = buf.slice(opening.index + opening[0].length);
            const tail = findTrailingBubbleRegionStart(after, resolveSpeaker);
            const body = tail < 0 ? after : after.slice(0, tail);
            heart = mergeThinkingParts(heart, body.replace(/<\/[^>]*$/, ''));
            buf = buf.slice(0, opening.index) + '\n' + (tail < 0 ? '' : after.slice(tail));
        }
        buf = buf.replace(/<\/心[理里]话\s*>/g, '\n');
        // A truncated closing tag must not turn a recalled line into visible text.
        if (final) {
            if (resolveSpeaker) buf = buf.replace(/(^|\n)([^<>\n：:]{1,48}[：:]\s*)<(撤回|recall)\s*>([^<]*)(?:<\/[^>\n]*)?$/i, '$1$2<$3>$4</$3>');
            buf = buf.replace(/(^|\n)[ \t]*<(撤回|recall)\s*>([^<]*)(?:<\/[^>\n]*)?$/i, '$1<$2>$3</$2>');
        }
        if (resolveSpeaker) {
            buf = repairGroupLines(buf);
            consumeTranslation();
        }
        let match;
        while ((match = buf.match(resolveSpeaker ? GROUP_BUBBLE : BUBBLE))) {
            const prefix = buf.slice(0, match.index);
            // A streamed example may be followed by </think> in a later chunk.
            if (!final && (unclosedThinkDepth(prefix) > 0 ||
                /(?:^|\n)[ \t]*<(?:msg|撤回|recall)(?=[\s>])[^>]*>/i.test(prefix) ||
                /<\|(?:begin_of_thought|thinking)\|>|◁think▷|\[(?:THINK|分析|思考|推理|思维链)\]|【(?:思考|思维链|推理|内心独白)】|```(?:thinking|analysis|think)/i.test(prefix))) break;
            const offset = resolveSpeaker ? 1 : 0;
            const tag = match[1 + offset].toLowerCase();
            let body = match[2 + offset];
            const end = match.index + match[0].length;
            adjacent = undefined;
            matched = true;
            if (resolveSpeaker) {
                let signature = match[1]?.trim();
                if (!signature) {
                    const inner = /^([^<>:\n：]{1,48})[：:]\s*(.+)$/s.exec(body);
                    if (inner && resolveSpeaker.known?.(inner[1].trim())) {
                        signature = inner[1].trim();
                        body = inner[2];
                    }
                }
                const attached = sameLine && !match.index && !match[0].startsWith('\n') && ['表情','sticker','撤回','recall'].includes(tag);
                if (signature || !attached) speaker = resolveSpeaker(signature || '');
            }
            sameLine = true;
            buf = buf.slice(end);
            await emitMessage(tag, body);
            consumeTranslation();
        }
    }

    return {
        async push(chunk) {
            if (!chunk) return;
            if (trailer) {
                trailer += String(chunk);
                return;
            }
            buf += String(chunk);
            // Keep spaces at chunk boundaries inside a message until its closing tag.
            if (chunk.includes('>') && (/<\/(?:msg|voice|ima|表情|sticker|转账|红包|撤回|recall)\s*>/i.test(buf)
                || (onHeart && emitted && /<\/心[理里]话\s*>/.test(buf))
                || (adjacent && /<\/i18n>/i.test(buf)))) await drain(false);
        },
        async end() {
            const trailingDial = !resolveSpeaker && /(?:^|\n)[ \t]*\{(?:拨号|拨通电话)\}\s*$/.exec(buf);
            const standalone = trailingDial && (!matched || trailingDial[0].startsWith('\n'));
            await drain(true);
            if (matched && emitted && trailer.length <= 32768) {
                const part = /^<social\s*>([\s\S]*?)<\/social\s*>\s*$/i.exec(trailer)?.[1].trim();
                // Old presets may still send the text-only JSON format.
                if (part != null && !/<\/?social\b/i.test(part) &&
                    (/^<(?:私聊|互聊)\s/.test(part) || !/[<>]/.test(part.replace(/<i18n>[^<>]*<\/i18n>/gi,'')))) {
                    social = part || '无';
                }
            }
            // Only a complete, standalone trailing instruction can start a call.
            // Wait for the final chunk so quotes and unfinished bubbles stay inert.
            if (!resolveSpeaker && !emitted && /^<沉默\s*\/>$/.test(buf.trim())) {
                silent = true;
                buf = '';
                return 0;
            }
            const dial = standalone && /(?:^|\n)[ \t]*\{(?:拨号|拨通电话)\}\s*$/.exec(buf);
            const canDial = dial && !/[<>]|```/.test(buf.slice(0,dial.index));
            if (canDial) buf = buf.slice(0,dial.index);
            if (!taggedOnly && !emitted && !dialing && !(matched && resolveSpeaker)) {
                const plain = buf.replace(/<电话>[^<]*(?:<\/电话>)?/g, '').replace(/<\/?(?:msg|voice|ima|表情|sticker|转账|红包|撤回|recall)(?=[\s>])[^>]*>/gi, '');
                for (const line of plain.split(/\n+/).map(s => s.trim()).filter(s => s && !s.startsWith('```'))) {
                    if (/^\{(?:拨号|拨通电话|接听|拒接|未接|挂断)\}$/.test(line)) continue;
                    if (resolveSpeaker) {
                        const pair = line.match(/^([^<>：:]{1,48})[：:]\s*(.+)$/);
                        if (/[<>]/.test(line)) continue;
                        speaker = resolveSpeaker(pair?.[1]?.trim() || '');
                        await emit({ role: 'char', text: pair?.[2] || line });
                        continue;
                    }
                    await emit({ role: 'char', text: line });
                }
            }
            if (canDial) dialing = true;
            buf = '';
            return emitted;
        },
        get emitted() { return emitted; },
        get dialing() { return dialing; },
        get silent() { return silent; },
        get social() { return social; },
        getThinking() { return thinking; },
        getHeart() { return heart; },
    };
}
