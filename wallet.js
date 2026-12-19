// Virtual money only. A wallet is the ordered list of settled entries for this
// Tavern account. Unopened offers live on the original message, never here.

const LIMIT = 9999999999; // cents per action
export function parseCents(value) {
    const m = String(value ?? '').trim().match(/^(\d{1,8})(?:\.(\d{1,2}))?$/);
    if (!m) return null;
    const cents = Number(m[1]) * 100 + Number((m[2] || '').padEnd(2, '0'));
    return cents > 0 ? cents : null;
}

export function money(cents) {
    const whole = Math.floor(cents / 100).toLocaleString('en-US');
    return whole + '.' + String(cents % 100).padStart(2, '0');
}

export function parsePayment(tag, body) {
    if (tag !== '转账' && tag !== '红包') return null;
    const match = String(body).trim().match(/^[¥￥]?\s*(\d+(?:\.\d+)?)元?(?:(?:\s*[|｜]\s*|\s+)([^<>]*))?$/u);
    const cents = match && parseCents(match[1]);
    if (!cents) return null;
    const note = (match[2] || '').replace(/\s+/g, ' ').trim();
    if (Array.from(note).length > 60) return null;
    return { kind: tag === '转账' ? 'transfer' : 'packet', cents, note };
}

export function paymentLabel(kind) {
    return kind === 'packet' ? '红包' : kind === 'transfer' ? '转账' : '添加虚拟零钱';
}

export function paymentText(payment, outgoing) {
    const status = outgoing ? '已送达' : payment.claimedAt != null ? '已领取' : '待领取';
    return '[' + paymentLabel(payment.kind) + '] ¥' + money(payment.cents)
        + (payment.note ? ' ' + payment.note : '') + '（' + status + '）';
}

function validAmount(p) {
    return Number.isSafeInteger(p.cents) && p.cents > 0 && p.cents <= LIMIT
        && typeof p.note === 'string' && Array.from(p.note).length <= 60
        && typeof p.id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(p.id);
}

export function validPayment(p) {
    return !!p && (p.kind === 'transfer' || p.kind === 'packet') && validAmount(p);
}

export function walletBalance(entries) {
    return entries.reduce((total, e) => total + (e.flow === 'out' ? -e.cents : e.cents), 0);
}

function validEntry(entry) {
    if (!entry || !validAmount(entry) || !Number.isSafeInteger(entry.ts) || entry.ts < 0 || entry.ts > 8640000000000000) return false;
    if (entry.flow === 'add') return entry.kind === 'credit';
    return validPayment(entry) && (entry.flow === 'in' || entry.flow === 'out')
        && typeof entry.key === 'string' && !!entry.key && typeof entry.peer === 'string';
}

export function restoreWallet(data) {
    if (!Array.isArray(data)) throw new Error('钱包记录格式错误');
    const ids = new Set();
    let balance = 0;
    return data.map(entry => {
        if (!validEntry(entry) || ids.has(entry.id)) throw new Error('钱包记录无效或重复');
        ids.add(entry.id);
        const { id, kind, cents, note, flow, ts, key, peer } = entry;
        balance += flow === 'out' ? -cents : cents;
        if (!Number.isSafeInteger(balance) || balance < 0) throw new Error('钱包余额异常');
        return { id, kind, cents, note, flow, ts, key, peer };
    });
}

// Commit synchronously before any DOM work. Use the same id for a card and
// its receipt, even when the action is opened from a different conversation.
export function postEntry(entries, entry) {
    if (!validEntry(entry)) return '请检查金额和留言';
    if (entries.some(e => e.id === entry.id)) return '这笔记录已入账';
    const balance = walletBalance(entries);
    if (entry.flow === 'out' && balance < entry.cents) return '零钱不足，可先在我的钱包添加虚拟零钱';
    if (entry.flow !== 'out' && !Number.isSafeInteger(balance + entry.cents)) return '余额已达上限';
    entries.push(entry);
    return '';
}

export function acceptPayment(entries, message, key, peer, now = Date.now()) {
    const p = message?.payment;
    if (message?.role !== 'char' || !validPayment(p) || p.claimedAt != null) return '这笔钱已领取或已失效';
    const error = postEntry(entries, { ...p, key, peer, ts: now, flow: 'in' });
    if (error) return error;
    p.claimedAt = now;
    message.text = paymentText(p, false);
    return '';
}

// Scan on opening the wallet only. Deleted and successfully rerolled offers
// vanish automatically. A settled receipt stays even if its chat is cleared.
export function pendingPayments(store, entries) {
    const seen = new Set(entries.map(e => e.id));
    const pending = [];
    for (const [key, bag] of Object.entries(store || {})) {
        if (!Array.isArray(bag?.threads)) continue;
        for (const thread of bag.threads) {
            if (!Array.isArray(thread?.messages)) continue;
            for (const message of thread.messages) {
                const p = message?.payment;
                if (message?.role !== 'char' || !validPayment(p) || p.claimedAt != null || seen.has(p.id)) continue;
                seen.add(p.id);
                pending.push({ key, message });
            }
        }
    }
    return pending.sort((a, b) => b.message.ts - a.message.ts);
}
