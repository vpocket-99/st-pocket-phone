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

export function paymentStatus(p, outgoing = false) {
    if (outgoing) return '已送达';
    if (p.rejectedAt != null) return '已拒收';
    if (p.returnedAt != null) return '已退回';
    return p.claimedAt != null ? '已领取' : '待领取';
}

export function paymentText(payment, outgoing) {
    const status = paymentStatus(payment, outgoing);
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

function matchesIncome(refund, original) {
    return refund.flow === 'out' && original?.flow === 'in' && original.key === refund.key
        && original.kind === refund.kind && original.cents === refund.cents;
}

export function restoreWallet(data) {
    if (!Array.isArray(data)) throw new Error('钱包记录格式错误');
    const ids = new Map();
    const returned = new Set();
    let balance = 0;
    return data.map(entry => {
        if (!validEntry(entry) || ids.has(entry.id)) throw new Error('钱包记录无效或重复');
        const { id, kind, cents, note, flow, ts, key, peer } = entry;
        const row = { id, kind, cents, note, flow, ts, key, peer };
        if (entry.refundOf != null) {
            if (!matchesIncome(entry, ids.get(entry.refundOf)) || returned.has(entry.refundOf)) {
                throw new Error('退回记录无效或重复');
            }
            row.refundOf = entry.refundOf;
            returned.add(entry.refundOf);
        }
        ids.set(id, row);
        balance += flow === 'out' ? -cents : cents;
        if (!Number.isSafeInteger(balance) || balance < 0) throw new Error('钱包余额异常');
        return row;
    });
}

// Commit synchronously before any DOM work. Use the same id for a card and
// its receipt, even when the action is opened from a different conversation.
export function postEntry(entries, entry) {
    if (!validEntry(entry)) return '请检查金额和留言';
    if (entries.some(e => e.id === entry.id)) return '这笔记录已入账';
    if (entry.refundOf != null) {
        if (entries.some(e => e.refundOf === entry.refundOf)) return '这笔钱已退回';
        if (!matchesIncome(entry, entries.find(e => e.id === entry.refundOf))) return '找不到对应的收款记录';
    }
    const balance = walletBalance(entries);
    if (entry.flow === 'out' && balance < entry.cents) return '零钱不足，可先在我的钱包添加虚拟零钱';
    if (entry.flow !== 'out' && !Number.isSafeInteger(balance + entry.cents)) return '余额已达上限';
    entries.push(entry);
    return '';
}

export function acceptPayment(entries, message, key, peer, now = Date.now()) {
    const p = message?.payment;
    if (message?.role !== 'char' || !validPayment(p) || paymentStatus(p) !== '待领取') return '这笔钱已处理或已失效';
    const { id, kind, cents, note } = p;
    const error = postEntry(entries, { id, kind, cents, note, key, peer, ts: now, flow: 'in' });
    if (error) return error;
    p.claimedAt = now;
    message.text = paymentText(p, false);
    return '';
}

const verbs = { claim: '领取', reject: '拒收', refund: '退回' };

// Keep the local notice and the pending model update in the original thread.
// It is neither a user bubble nor a trigger for an automatic reply.
export function actOnPayment(entries, messages, message, key, peer, action, refundId, now = Date.now()) {
    const p = message?.payment;
    if (!messages?.includes(message) || message.role !== 'char' || !validPayment(p)
        || !Object.hasOwn(verbs, action)) return '找不到这笔款项';
    const { id, kind, cents, note } = p;
    if (action === 'refund') {
        if (paymentStatus(p) !== '已领取') return '这笔钱无法退回';
        const error = postEntry(entries, {
            id: refundId, refundOf: id, kind, cents, note, key, peer, flow: 'out', ts: now,
        });
        if (error) return error;
        p.returnedAt = now;
    } else if (action === 'reject') {
        if (paymentStatus(p) !== '待领取' || entries.some(e => e.id === id)) return '这笔钱已处理或已失效';
        p.rejectedAt = now;
    } else {
        const error = acceptPayment(entries, message, key, peer, now);
        if (error) return error;
    }
    message.text = paymentText(p, false);
    messages.push({
        role: 'meta', ts: now, text: `你已${verbs[action]}了${paymentLabel(kind)}。`,
        paymentNotice: { action, kind, cents, ...(message.speaker ? { peer } : {}) },
    });
    return '';
}

export function paymentUpdate({ action, kind, cents, peer }) {
    if (!Object.hasOwn(verbs, action) || !['packet', 'transfer'].includes(kind)
        || !Number.isSafeInteger(cents) || cents <= 0 || cents > LIMIT) return '';
    return `【用户已${verbs[action]}了${peer || '你'}发来的${paymentLabel(kind)}（¥${money(cents)}）。】`;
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
                if (message?.role !== 'char' || !validPayment(p) || paymentStatus(p) !== '待领取' || seen.has(p.id)) continue;
                seen.add(p.id);
                pending.push({ key, message });
            }
        }
    }
    return pending.sort((a, b) => b.message.ts - a.message.ts);
}
