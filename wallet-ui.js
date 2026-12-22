import { money, paymentLabel, paymentStatus, walletBalance } from './wallet.js';

function text(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const drawings = {
    wallet: '<path d="M20 7V5q0-2-2.4-1.7L5 5.4Q2 6 2 9v10q0 2 2 2h15q2 0 2-2v-3M3 8h16q2 0 2 2v1"/><path d="M22 11h-6a2.5 2.5 0 1 0 0 5h6z"/><circle cx="16.4" cy="13.5" r=".8" fill="currentColor" stroke="none"/>',
    transfer: '<path d="M3 8h17l-4.7-4.6M21 16H4l4.7 4.6"/>',
    packet: '<rect x="2" y="8" width="20" height="5" rx="1.6"/><path d="M4 13v6.5q0 2 2 2h12q2 0 2-2V13M12 8v13M12 8C1 9 4-3 10 4q1 1.2 2 4c1-3 2-5.5 5-5.5 4.5 0 4.3 6-5 5.5Z"/>',
    credit: '<path d="M12 5v14M5 12h14"/>',
    done: '<path d="m4 12 5.1 5.2L20 6.4"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
};

export function icon(key) {
    return `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${drawings[key]}</svg>`;
}

function badge(kind, done = false) {
    return `<span class="pp-pay-icon" data-kind="${kind}">${icon(done ? 'done' : kind)}</span>`;
}

// CSS chooses the illustration, including for cards already in the conversation.
const packetArt = `<span class="pp-packet-art" aria-hidden="true">
    <svg viewBox="0 0 100 88" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">
        <path d="M13 17v9m-4-5h8m66-7v10m-5-5h10M89 63v7m-3-3h6"/>
        <g transform="rotate(-9 50 46)">
            <path d="M16 38 46 15q4-3 8 0l30 23v33H16Z" fill="var(--letter-fold)"/>
            <rect x="24" y="22" width="52" height="42" rx="4" fill="var(--letter-paper)"/>
            <path d="M50 47c-6-5-12-8-10-14 1-5 8-5 10 0 4-6 11-5 11 2 0 5-7 10-11 12Z" fill="currentColor" stroke-width="1.2"/>
            <path d="M16 37 49 59 84 37V72q0 4-4 4H20q-4 0-4-4Z" fill="var(--letter-flap)"/>
            <path d="M17 74 46 53q4-3 8 0l29 21q-1 2-5 2H21q-3 0-4-2Z" fill="var(--letter-fold)"/>
        </g>
    </svg>
</span>`;
const defaultWish = '恭喜发财，大吉大利';

function packetCard(p, sent, state) {
    const settled = state !== '待领取';
    const status = settled ? state : '拆开';
    const amount = sent || p.claimedAt != null ? '¥' + money(p.cents) : '';
    const wide = amount.length > 9;
    return `<button type="button" class="pp-pay-card${wide ? ' pp-packet-wide' : ''}" data-kind="packet" data-settled="${settled}">
        <span class="pp-packet-copy">
            <span class="pp-packet-label">${icon('packet')}红包${wide ? ' · ' + status : ''}</span>
            <strong>${text(p.note || defaultWish)}</strong>
            <span class="pp-packet-status">${amount ? '<b>' + amount + '</b>' : ''}<span>${wide ? '' : status}${icon('next')}</span></span>
        </span>
        ${packetArt}
    </button>`;
}

function sendKeys() {
    return `<button type="button" data-wallet-act="transfer">${badge('transfer')}转账</button>
        <button type="button" data-wallet-act="packet">${badge('packet')}发红包</button>`;
}

export function shortcuts() {
    return `<nav class="pp-settings-group pp-pay-shortcuts" aria-label="钱包与转账">
        <button type="button" data-tab="wallet">${badge('wallet')}我的钱包</button>${sendKeys()}
    </nav>`;
}

export function card(message) {
    const p = message.payment;
    const sent = message.role === 'user';
    const state = paymentStatus(p, sent);
    if (p.kind === 'packet') return packetCard(p, sent, state);
    const status = state === '待领取' ? '确认收款' : state;
    const detail = p.note || (sent ? '已转给对方' : '转账给你');
    return `<button type="button" class="pp-pay-card" data-kind="${p.kind}" data-settled="${state !== '待领取'}">
        <span class="pp-pay-face">${badge(p.kind, state === '已领取')}
            <span><strong>¥${money(p.cents)}</strong><small>${text(detail)}</small></span>
        </span>
        <span class="pp-pay-foot"><span>${paymentLabel(p.kind)}</span><span>${status}${icon('next')}</span></span>
    </button>`;
}

function when(ts) {
    const date = new Date(ts);
    if (!Number.isFinite(date.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return date.getFullYear() + '.' + pad(date.getMonth() + 1) + '.' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}

function record(p, peer, pending) {
    const hidden = pending && p.kind === 'packet';
    const outgoing = p.flow === 'out';
    const label = p.flow === 'add' ? paymentLabel(p.kind) : (p.refundOf ? '退回给 ' : outgoing ? '给 ' : '来自 ') + peer;
    const caption = pending ? p.note || (hidden ? defaultWish : '待收款') : when(p.ts);
    const amount = hidden ? '拆红包' : (pending ? '' : outgoing ? '−' : '+') + '¥' + money(p.cents);
    return `<button type="button" class="pp-pay-row" data-wallet-act="${pending ? 'claim' : 'detail'}" data-id="${text(p.id)}">
        ${badge(p.kind)}
        <span class="pp-pay-description"><strong>${text(label)}</strong><small>${text(caption)}</small></span>
        <span class="pp-pay-amount" data-flow="${pending ? 'pending' : p.flow}">${amount}</span>
        ${icon('next')}
    </button>`;
}

export function account({ entries, pending, name, filter, recipient }) {
    const balance = walletBalance(entries);
    const filtered = entries.filter(p => filter === 'all' || (filter === 'out' ? p.flow === 'out' : p.flow !== 'out'));
    const filters = [['all','全部'], ['in','收入'], ['out','支出']];
    return `<div class="pp-settings-wrap pp-wallet-wrap">
        <div class="pp-wallet-summary">
            <div>${icon('wallet')}<span>虚拟零钱</span></div>
            <button type="button" data-wallet-act="credit">${icon('credit')}添加零钱</button>
            <strong data-wallet-balance>${'¥' + money(balance)}</strong>
            <small>仅用于角色互动</small>
        </div>
        ${recipient ? `<div class="pp-wallet-recipient">发给 <b>${text(recipient)}</b></div><nav class="pp-settings-group pp-pay-shortcuts">${sendKeys()}</nav>`
            : '<p class="pp-help">进入角色对话后即可转账或发红包。</p>'}
        ${pending.length ? `<h3>待领取 · ${pending.length}</h3><div class="pp-settings-group">${pending.map(({key, message})=>record(message.payment, message.speaker || name(key), true)).join('')}</div>` : ''}
        <div class="pp-wallet-heading"><h3>零钱明细</h3><div class="pp-wallet-tabs" role="group" aria-label="筛选明细">
            ${filters.map(([id,label])=>`<button type="button" data-wallet-act="filter" data-filter="${id}" aria-pressed="${filter === id}">${label}</button>`).join('')}
        </div></div>
        ${filtered.length ? `<div class="pp-settings-group">${filtered.reverse().map(p=>record(p,p.peer,false)).join('')}</div>`
            : `<div class="pp-wallet-empty">${icon('wallet')}<span>${entries.length ? '暂无这类记录' : '领取转账或红包后，明细会显示在这里。'}</span></div>`}
    </div>`;
}

export function form(kind, peer, balance) {
    const add = kind === 'credit';
    const packet = kind === 'packet';
    return `<div class="pp-pay-form" data-kind="${kind}">
        <div class="pp-pay-peer">${packet ? packetArt : badge(kind)}<strong>${add ? '我的钱包' : '发给 ' + text(peer)}</strong></div>
        <label for="pp-pay-value">金额</label>
        <div class="pp-pay-input"><span>¥</span><input id="pp-pay-value" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off"></div>
        ${add ? '' : `<label for="pp-pay-note">${packet ? '祝福语' : '转账说明'}</label>
        <input id="pp-pay-note" type="text" maxlength="60" placeholder="${packet ? defaultWish : '添加留言（选填）'}" autocomplete="off">`}
        <p>可用零钱 ¥${money(balance)} · ${add ? '仅增加虚拟余额' : '发送后立即扣除'}</p>
        <div class="pp-pay-error" role="alert"></div>
    </div>`;
}

export function receipt(p, peer, pending, { refundable = false, confirm = '' } = {}) {
    const hidden = (pending || p.rejectedAt != null) && p.kind === 'packet';
    const description = p.flow === 'add' ? '虚拟零钱' : (p.refundOf ? '退回给 ' : p.flow === 'out' ? '发给 ' : '来自 ') + peer;
    const note = p.note || (p.kind === 'packet' ? defaultWish : '');
    const status = p.refundOf || p.returnedAt != null ? '已退回' : p.rejectedAt != null ? '已拒收'
        : p.flow === 'out' ? '已送达' : '已入账';
    const detail = confirm === 'reject' ? '拒收后无法再领取，钱包余额不变。'
        : confirm === 'refund' ? '将从钱包扣除这笔零钱，原路退回给对方。'
        : pending ? '领取后存入我的钱包' : status + ' · ' + when(p.returnedAt ?? p.rejectedAt ?? p.ts);
    return `<div class="pp-pay-receipt" data-kind="${p.kind}" data-open="${hidden}" data-settled="${!pending}" data-final="${!pending && !refundable && !confirm}">
        ${p.kind === 'packet' ? packetArt : ''}
        <strong>${text(description)}</strong>
        ${hidden ? '' : `<b>¥${money(p.cents)}</b>`}
        ${note ? `<span class="pp-pay-note">${text(note)}</span>` : ''}
        <small>${detail}</small>
    </div>`;
}
