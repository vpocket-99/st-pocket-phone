import { parsePayment, paymentText } from './wallet.js';

// Pure conversation rules shared by the extension and its offline tests.

export function isReply(m) {
    return m?.role === 'char' || m?.role === 'voice' || m?.role === 'photo' || m?.role === 'sticker';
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

export function messageContent(message) {
    const { role, text, quote } = message;
    if (role === 'char' && message.recall === 'char') return `[已撤回] ${text}`;
    if (role === 'user') {
        if (message.recall === 'hidden') return '用户撤回了一条消息';
        const body = message.photoPath || message.photoSummary ? ['[照片]', photoDescription(message.photoSummary)].filter(Boolean).join(' ')
            : message.stickerUrl ? `[表情] ${text}` : text;
        if (message.recall === 'seen') return `用户撤回了一条消息：${body}`;
        return quote?.text ? `${quote.user || 'User'}回复「${quote.text}」：${body}` : body;
    }
    if (role === 'sticker') return `[表情] ${text}`;
    if (role === 'photo') return `[照片] ${text}`;
    if (role === 'voice') return `[语音] ${plainSpeech(text)}`.trim();
    return text;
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

export function randomBubbleGapMs() {
    return 200 + Math.floor(Math.random() * 1801);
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
function findTrailingBubbleRegionStart(text) {
    const s = String(text || '');
    const re = /(?:^|\n)[ \t]*<(msg|voice|ima|表情|sticker|转账|红包|撤回|recall)(?=[\s>])[^>]*>[\s\S]*?<\/\1>/gi;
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
 * @param {{ allowUnclosed?: boolean }} [opts]
 * @returns {{ clean: string, thinking: string }}
 */
function extractThinkingFromText(raw, opts = {}) {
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
            const trailRel = findTrailingBubbleRegionStart(after);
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
const BUBBLE = /(?:^|\n)[ \t]*(?:(?:語音訊息|语音消息|语音讯息|照片|圖片|图片|表情包?|贴图)[ \t]*[：:]?[ \t]*)?<(msg|voice|ima|表情|sticker|转账|红包|撤回|recall)(?=[\s>])[^>]*>([\s\S]*?)<\/\1\s*>/i;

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

export function createTagStreamParser(onBubble, onPhoto) {
    let buf = '';
    let emitted = 0;
    let thinking = '';
    let heart = '';

    async function emit(bubble) {
        if (!bubble) return;
        emitted += 1;
        await onBubble(bubble);
    }

    async function emitMessage(tag, body) {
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
        // Never expose nested tags inside an unfinished summary across SSE chunks.
        if (!final && buf.toLowerCase().lastIndexOf('<photo_memory') > buf.toLowerCase().lastIndexOf('</photo_memory')) return;
        buf = stripPhotoMemories(buf, onPhoto);
        const extracted = extractThinkingFromText(buf, { allowUnclosed: final });
        if (extracted.thinking) thinking = mergeThinkingParts(thinking, extracted.thinking);
        buf = extracted.clean;
        // Don't interpret an example inside an unfinished reading or monologue
        // as a sent SMS. Only the role's separate block belongs to this panel.
        if (!final && /<心[理里]话/.test(buf) && unclosedThinkDepth(buf)) return;
        buf = buf.replace(/<心[理里]话\s*>([\s\S]*?)<\/心[理里]话\s*>/g, (_, text) => {
            heart = mergeThinkingParts(heart, text);
            return '\n';
        });
        const opening = /<心[理里]话\s*>/.exec(buf);
        if (opening) {
            if (!final) return;
            const after = buf.slice(opening.index + opening[0].length);
            const tail = findTrailingBubbleRegionStart(after);
            const body = tail < 0 ? after : after.slice(0, tail);
            heart = mergeThinkingParts(heart, body.replace(/<\/[^>]*$/, ''));
            buf = buf.slice(0, opening.index) + '\n' + (tail < 0 ? '' : after.slice(tail));
        }
        buf = buf.replace(/<\/心[理里]话\s*>/g, '\n');
        // A truncated closing tag must not turn a recalled line into visible text.
        if (final) {
            buf = buf.replace(/(^|\n)[ \t]*<(撤回|recall)\s*>([^<]*)(?:<\/[^>\n]*)?$/i, '$1<$2>$3</$2>');
        }
        let match;
        while ((match = buf.match(BUBBLE))) {
            const prefix = buf.slice(0, match.index);
            // A streamed example may be followed by </think> in a later chunk.
            if (!final && (unclosedThinkDepth(prefix) > 0 ||
                /(?:^|\n)[ \t]*<(?:msg|撤回|recall)(?=[\s>])[^>]*>/i.test(prefix) ||
                /<\|(?:begin_of_thought|thinking)\|>|◁think▷|\[(?:THINK|分析|思考|推理|思维链)\]|【(?:思考|思维链|推理|内心独白)】|```(?:thinking|analysis|think)/i.test(prefix))) break;
            buf = buf.slice(match.index + match[0].length).trimStart();
            await emitMessage(match[1].toLowerCase(), match[2]);
        }
    }

    return {
        async push(chunk) {
            if (!chunk) return;
            buf += String(chunk);
            // Keep spaces at chunk boundaries inside a message until its closing tag.
            if (chunk.includes('>') && /<\/(?:msg|voice|ima|表情|sticker|转账|红包|撤回|recall)\s*>/i.test(buf)) await drain(false);
        },
        async end() {
            await drain(true);
            if (!emitted) {
                const plain = buf.replace(/<\/?(?:msg|voice|ima|表情|sticker|转账|红包|撤回|recall)(?=[\s>])[^>]*>/gi, '');
                for (const line of plain.split(/\n+/).map(s => s.trim()).filter(s => s && !s.startsWith('```'))) {
                    await emit({ role: 'char', text: line });
                }
            }
            buf = '';
            return emitted;
        },
        get emitted() { return emitted; },
        getThinking() { return thinking; },
        getHeart() { return heart; },
    };
}
