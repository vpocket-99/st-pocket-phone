import * as Presets from '../preset-sync.js';
import * as Generation from '../generation.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as Wallet from '../wallet.js';
import * as stickers from '../stickers.js';
import { createIdleReply } from '../conversation.js';
import { createVoiceKeyStore } from '../voice-keys.js';

const cn = ['owner', 'minimax', 'https://api.minimax.cn'];
const intl = ['owner', 'minimax', 'https://api.minimax.io'];
const second = ['other', 'minimax', cn[2]];
const favorite = ['owner', 'favorite', cn[2]];

function database() {
    const records = new Map();
    const id = JSON.stringify;
    return {
        has: key => records.has(id(key)),
        put: (key, value) => records.set(id(key), structuredClone(value)),
        list: () => [...records.keys()].map(key => JSON.parse(key)),
        putAll(entries) { for (const [key, value] of entries) this.put(key, value); },
        get: key => structuredClone(records.get(id(key))),
        remove: key => records.delete(id(key)),
        removeProvider: ([user, provider]) => {
            for (const key of records.keys()) {
                const [a, p] = JSON.parse(key);
                if (a === user && p === provider) records.delete(key);
            }
        },
    };
}

test('reload restores encrypted keys in the matching account, provider and endpoint only', async () => {
    const db = database();
    const keys = createVoiceKeyStore(db, webcrypto);
    assert.equal(await keys.save(...cn, ' Bearer first '), 'saved');
    const record = db.get(cn);
    assert.equal(record.cryptoKey.extractable, false);
    assert.ok(record.bytes.byteLength > 0);
    assert.doesNotMatch(JSON.stringify(record), /first/);
    const reopened = createVoiceKeyStore(db, webcrypto);
    assert.equal(await reopened.read(...cn), 'first');
    assert.equal(await reopened.read('owner', 'minimax', cn[2] + '/'), 'first');
    for (const target of [intl, second, favorite, ['owner','minimax',cn[2] + '/other']]) {
        assert.equal(await reopened.status(...target), 'empty');
        assert.equal(await reopened.read(...target), '');
    }
    db.put(intl, record);
    await assert.rejects(reopened.read(...intl), /无法读取/);
    await reopened.save(...intl, 'international');
    await reopened.save(...second, 'second');
    await reopened.save(...favorite, 'favorite');
    await reopened.save(...cn, 'updated');
    assert.equal(await reopened.read(...cn), 'updated');
    await assert.rejects(reopened.save(...cn, 'bad key'), /格式异常/);
    assert.equal(await reopened.read(...cn), 'updated');
    await reopened.remove(...cn);
    assert.equal(await reopened.read(...cn), '');
    assert.equal(await reopened.read(...intl), 'international');
    await reopened.removeProvider('owner', 'minimax');
    assert.equal(await reopened.read(...intl), '');
    assert.equal(await reopened.read(...second), 'second');
    assert.equal(await reopened.read(...favorite), 'favorite');
});

test('no unencrypted persistence without explicit permission, no silent fallback on write failure', async () => {
    const db = database();
    const lan = createVoiceKeyStore(db, {});
    assert.equal(await lan.save(...cn,'transient'), 'session');
    assert.equal(await lan.read(...cn), 'transient');
    assert.equal(await lan.read(...second), '');
    assert.equal(db.has(cn), false);
    lan.clearSession();
    assert.equal(await lan.read(...cn), '');
    assert.equal(await lan.save(...cn, 'consented', true), 'saved');
    assert.equal(await createVoiceKeyStore(db, {}).read(...cn), 'consented');
    const fail = () => { throw new Error('blocked'); };
    const blocked = createVoiceKeyStore({ put: fail, get: fail, has: fail }, webcrypto);
    assert.equal(await blocked.status(...cn), 'unavailable');
    assert.equal(await blocked.save(...cn, 'transient'), 'session');
    assert.equal(await blocked.status(...cn), 'session');
    assert.equal(await blocked.read(...cn), 'transient');
    await assert.rejects(blocked.read(...intl), /无法读取/);
});

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');

function backupUI(store, account, initial = {}, confirm = true) {
    const errors = [];
    const input = { value: '' };
    const doc = { addEventListener() {}, getElementById: () => input };
    const env = { Presets,
        ...stickers, Wallet, createIdleReply, Generation, getCurrentUserHandle: () => account, createVoiceKeyStore: () => store,
        extension_settings: { 'st-pocket-phone': initial }, saveSettingsDebounced() {},
        window: { ...doc, confirm: () => confirm }, document: doc,
        toastr: { success() {}, error: text => errors.push(text) },
    };
    const api = new Function(...Object.keys(env), source.slice(source.indexOf('const MODULE_NAME'), source.indexOf('jQuery(async () => {')) + `
        stopVoice = loadThread = persistSettingsNow = syncInlineApiForm = updateExtSettingsForm = refreshFab =
            applyBubbleColorVars = applyChatBackground = updateHeader = renderMessages = () => {};
        return { serialize: serializePocketPhoneBackup, settings: getSettings(),
            restore: text => onImportFilePicked({target:{files:[{text:async()=>text}]}}) };
    `)(...Object.values(env));
    return { ...api, errors };
}

test('personal JSON backup restores all saved sites and favorites in a fresh browser account', async () => {
    const sender = createVoiceKeyStore(database(), webcrypto);
    for (const [target, val] of [[cn,'china'],[intl,'global'],[favorite,'custom'],[second,'private']]) {
        await sender.save(...target,val);
    }
    await sender.save('owner','gone',cn[2],'unrelated');
    const ui = backupUI(sender, 'owner', {
        memoryGeneration:{temperature:0,stream:false,reasoning_effort:'high'},
        apiKey:'chat-test', memoryApiKey:'memory-test', apiProfiles:[{apiKey:'favorite-test'}],
        voiceCustomProviders:[{id:'favorite',url:cn[2],family:'minimax'}],
        phonePresets:{test:{settings:{proxy_password:'proxy-test',custom_include_headers:'header-test'}}},
    });
    const raw = await ui.serialize(true);
    const payload = JSON.parse(raw);
    assert.equal(payload.version,2);
    assert.equal(payload.voiceCredentials.length,3);
    assert.doesNotMatch(raw,/private|unrelated/);
    assert.doesNotMatch(JSON.stringify(ui.settings),/voiceCredentials|"china"|"global"/);
    const db = database();
    const recipient = createVoiceKeyStore(db,webcrypto);
    const imported = backupUI(recipient,'new-account');
    await imported.restore(raw);
    assert.deepEqual(imported.errors,[]);
    for (const [target, val] of [[cn,'china'],[intl,'global'],[favorite,'custom']]) {
        const id = ['new-account', ...target.slice(1)];
        assert.equal(await createVoiceKeyStore(db,webcrypto).read(...id),val);
        assert.equal(db.get(id).cryptoKey.extractable,false);
    }
    assert.equal(await recipient.read(...cn),'');
    assert.equal(imported.settings.apiKey,'chat-test');
    assert.equal(imported.settings.memoryApiKey,'memory-test');
    assert.deepEqual(imported.settings.memoryGeneration,{temperature:0,stream:false,reasoning_effort:'high'});
    assert.equal(imported.settings.apiProfiles[0].apiKey,'favorite-test');
    assert.doesNotMatch(JSON.stringify(imported.settings),/voiceCredentials|"china"|"global"/);
    const safe = await ui.serialize(false);
    assert.doesNotMatch(safe,/voiceCredentials|chat-test|memory-test|favorite-test|proxy-test|header-test|"china"|"global"/);
    assert.equal(ui.settings.apiProfiles[0].apiKey,'favorite-test');
    assert.equal(ui.settings.phonePresets.test.settings.proxy_password,'proxy-test');
});

test('cancel, invalid records and storage failure leave existing keys and settings intact', async () => {
    const db = database();
    const store = createVoiceKeyStore(db,webcrypto);
    await store.save(...cn,'original');
    const backup = {
        type:'st-pocket-phone-backup', version:2, data:{apiKey:'replacement'},
        voiceCredentials:[{provider:'minimax',url:cn[2],key:'updated'}],
    };
    await backupUI(store,'owner',{},false).restore(JSON.stringify(backup));
    assert.equal(await store.read(...cn),'original');
    const ui = backupUI(store,'owner',{apiKey:'original-chat'});
    for (const record of [
        {provider:'minimax',url:intl[2],key:'missing value'},
        {provider:'minimax',url:'http://example.test',key:'insecure'},
        {provider:'unknown',url:intl[2],key:'hidden'},
        {provider:'minimax',url:cn[2]+'/',key:'duplicate'},
    ]) {
        await ui.restore(JSON.stringify({...backup, voiceCredentials:[...backup.voiceCredentials,record]}));
        assert.equal(await store.read(...cn),'original');
        assert.equal(ui.settings.apiKey,'original-chat');
    }
    db.putAll = () => { throw new Error('blocked'); };
    await ui.restore(JSON.stringify(backup));
    assert.equal(ui.errors.length,5);
    assert.equal(await store.read(...cn),'original');
    assert.equal(ui.settings.apiKey,'original-chat');
    await ui.restore(JSON.stringify({...backup,version:1}));
    assert.equal(ui.settings.apiKey,'replacement');
    assert.equal(await store.read(...cn),'original');
});

test('wallet backup roundtrip preserves settled records, rejects duplicates, and supports old backups', async () => {
    const store = createVoiceKeyStore(database(), webcrypto);
    const gift = { id:'gift', kind:'packet', cents:8800, note:'生日快乐', flow:'in', ts:1000, key:'char:A', peer:'A' };
    const sender = backupUI(store, 'owner', {wallet:[gift]});
    const raw = await sender.serialize(false);
    const recipient = backupUI(store, 'owner');
    await recipient.restore(raw);
    assert.deepEqual(recipient.errors, []);
    assert.deepEqual(recipient.settings.wallet, [gift]);
    const backup = JSON.parse(raw);
    delete backup.data.wallet;
    await recipient.restore(JSON.stringify(backup));
    assert.deepEqual(recipient.settings.wallet, [gift]);
    backup.data.wallet = [gift, gift];
    await recipient.restore(JSON.stringify(backup));
    assert.equal(recipient.errors.length, 1);
    assert.deepEqual(recipient.settings.wallet, [gift]);
});
