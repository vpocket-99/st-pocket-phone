// Labels live outside the payload. A history row can contain the very same
// text as a rule, so trace object identity through trimming and time labels.
const labels = new WeakMap();
export function labelMessage(message, identifier, name) {
    labels.set(message, {identifier, name});
    return message;
}
export const messageLabel = message => labels.get(message);

export function openingInput(text) {
    return text.replace(/【{{user}}\s*本轮发出的短信】\s*<UserInput>\s*{{\s*phoneInput\s*}}\s*<\/UserInput>/g, '{{phoneInput}}');
}

// Work on request objects only. Never look for delimiters in expanded SMS text.
export function promptSections(data) {
    const rules = [], opening = [], closing = [], inputs = [];
    let inserted = false;
    function add(p, text, expand, marker = false, depth, onRow) {
        const source = marker ? '' : text;
        const tail = /{{\s*phoneHistory\s*}}/;
        const target = /{{\s*phoneInput\s*}}/.test(source) ? inputs
            : tail.test(source) || p.identifier === 'sms_history_end' ? closing
            : p.identifier === 'sms_summary' || /{{\s*phoneMemory\s*}}/.test(source) ? opening : rules;
        const push = content => {
            if (!content?.trim()) return;
            const m = labelMessage({ role: p.role || 'system', content }, p.identifier, p.name);
            if (depth && target === rules && p.injection_position === 1) {
                depth.push({ m, depth:p.injection_depth, priority:p.injection_order });
            } else target.push(m);
            onRow?.(m);
        };
        if (tail.test(source) && data.smsTail?.length) {
            const [prefix,...suffix] = text.split(tail);
            push(expand(prefix));
            if (!inserted) target.push(...data.smsTail);
            inserted = true;
            push(expand(suffix.join('')));
        } else push(expand(text));
    }
    function finish() {
        if (!inserted && data.smsTail?.length) closing.push(...data.smsTail);
        return { rules, opening, closing, inputs };
    }
    return {add, finish};
}

// The exact message objects identify trimmable history. Never match by text,
// truncate a bubble, or remove a rule, a user input or a depth injection.
export async function fitHistory(result, { ctx, settings, signal, onTrim, history, summaries = new Map() }) {
    if (!ctx.getTokenCountAsync || !settings.openai_max_context) return result;
    const budget = Math.max(1, settings.openai_max_context - (settings.openai_max_tokens || 0));
    const count = async rows => {
        signal?.throwIfAborted();
        return await ctx.getTokenCountAsync(rows.map(m => m.content).join('\n')) + rows.length * 4;
    };
    if (await count(result) <= budget) return result;
    const candidates = result.filter(m => history.has(m));
    if (!candidates.length) throw Error('contextLimit');
    const indices = new Map(candidates.map((m,i) => [m,i]));
    const trim = n => {
        const kept = [];
        for (const m of result) {
            if (!(indices.get(m) < n)) kept.push(m);
            else if (summaries.has(m)) kept.push(labelMessage({role:'system', content:summaries.get(m)}, 'mainHistory', '主聊摘要'));
        }
        return kept;
    };
    // Prefer an abbreviated floor to dropping its memory along with the raw tail.
    // Keep at least the newest history or the summary of that floor.
    let lo = 1, hi = candidates.length - Number(!summaries.has(candidates.at(-1)));
    if (!hi || await count(trim(hi)) > budget) throw Error('contextLimit');
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (await count(trim(mid)) > budget) lo = mid + 1;
        else hi = mid;
    }
    const kept = trim(lo);
    onTrim?.(lo);
    return kept;
}
