import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTagStreamParser } from '../conversation.js';
import * as Wallet from '../wallet.js';
import * as WalletUI from '../wallet-ui.js';

function offer(id = 'gift', cents = 1314) {
    return { role: 'char', ts: 110, payment: { kind: 'packet', id, cents, note: '生日快乐' } };
}
const credit = { id: 'credit', kind: 'credit', cents: 10, flow: 'add', note: '', ts: 200 };
const sent = { ...offer('out', 30).payment, flow: 'out', key: 'char:a', peer: '小明', ts: 300 };

async function bubbles(...chunks) {
    const result = [];
    const parser = createTagStreamParser(b => result.push(b));
    for (const chunk of chunks) await parser.push(chunk);
    await parser.end();
    return result;
}

test('wallet parses closed tags consistently across every stream split and ignores reasoning', async () => {
    const text = '<think>例子\n<红包>999</红包>\n</think>\n<转账>52 奶茶钱</转账>\n<红包>88.88 生日快乐</红包>\n<msg>收下吧</msg>';
    for (let split = 0; split <= text.length; ++split) {
        const result = await bubbles(text.slice(0, split), text.slice(split));
        assert.deepEqual(result.map(b => b.payment), [
            { kind: 'transfer', cents: 5200, note: '奶茶钱' },
            { kind: 'packet', cents: 8888, note: '生日快乐' },
            undefined,
        ]);
        assert.equal(result[0].text, '[转账] ¥52.00 奶茶钱（待领取）');
    }
});

test('common model variations work and malformed offers cannot become payments', async () => {
    assert.equal((await bubbles('<msg><红包>0.01</红包></msg>'))[0].payment.cents, 1);
    assert.deepEqual(Wallet.parsePayment('转账', '￥12.5元｜ 午饭'), {kind:'transfer', cents:1250, note:'午饭'});
    assert.equal(Wallet.parsePayment('红包', '99999999.99').cents, 9999999999);
    for (const body of ['0', '', '.5', '0.0001', '1e3', '-20', 'NaN', '100000000', '十元', '1,200', '2 <img>', '8 ' + '好'.repeat(61)]) {
        assert.equal(Wallet.parsePayment('红包', body), null);
    }
    for (const raw of ['[红包] ¥6.00', '<红包>20', '<转账>-1</转账>', '<msg>比如 <红包>8</红包></msg>', '<photo_memory id="1">\n<红包>6</红包>\n</photo_memory>']) {
        assert.equal((await bubbles(raw)).some(m => m.payment), false);
    }
});

test('claims from other threads are idempotent and survive chat deletion and restoration', () => {
    const a = offer(), b = offer('gift2'), duplicate = structuredClone(a);
    const store = { first: { threads: [{messages:[a, {...offer('sent'), role:'user'}]}] },
        second: { threads: [{messages:[b]}, {messages:[duplicate]}] } };
    const entries = [];
    assert.equal(Wallet.pendingPayments(store, entries).length, 2);
    assert.equal(Wallet.walletBalance(entries), 0);
    assert.ok(Wallet.acceptPayment(entries, {...a,role:'user'}, 'first', '夏'));
    assert.equal(Wallet.acceptPayment(entries, a, 'first', '夏', 161), '');
    assert.match(a.text, /已领取/);
    assert.ok(Wallet.acceptPayment(entries, a, 'first', '夏'));
    assert.ok(Wallet.acceptPayment(entries, duplicate, 'second', '冬'));
    assert.deepEqual(Wallet.pendingPayments(store, entries), [{key:'second',message:b}]);
    store.second.threads.length = store.first.threads.length = 0;
    assert.deepEqual(Wallet.pendingPayments(store, entries), []);
    assert.equal(Wallet.walletBalance(Wallet.restoreWallet(JSON.parse(JSON.stringify(entries)))), 1314);
});

test('integer cents, overdrafts, repeated confirmation and corrupt backup protection', () => {
    const entries = [];
    assert.ok(Wallet.postEntry(entries, sent));
    assert.equal(Wallet.postEntry(entries, credit), '');
    assert.equal(Wallet.postEntry(entries, {...credit,id:'credit2',cents:20}), '');
    assert.equal(Wallet.money(Wallet.walletBalance(entries)), '0.30');
    assert.equal(Wallet.postEntry(entries, sent), '');
    assert.ok(Wallet.postEntry(entries, sent));
    assert.equal(Wallet.walletBalance(entries), 0);
    assert.equal(entries.length, 3);
    for (const data of [{}, [credit, credit], [sent], [{...credit,cents:-1}], [{...credit,ts:'none'}], [{...sent,flow:'add'}]]) {
        assert.throws(()=>Wallet.restoreWallet(data));
    }
});

test('unopened packet hides amount and dynamic notes and names stay plain text', () => {
    const msg = offer();
    const entries = [];
    msg.payment.note = '<img onerror="x">';
    const pending = [{ key:'char:a', message:msg }];
    const view = WalletUI.account({entries,pending,name:()=>'<i>peer',filter:'all',recipient:'<i>peer'});
    for (const html of [view, WalletUI.card(msg), WalletUI.receipt(msg.payment, '<i>peer', true)]) {
        assert.doesNotMatch(html, /13\.14|<img|<i>/);
        assert.match(html, /&lt;img/);
    }
    Wallet.acceptPayment(entries, msg, 'char:a', '小明');
    assert.match(WalletUI.card(msg), /13\.14/);
});
