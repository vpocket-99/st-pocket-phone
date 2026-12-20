// Exercise the extension's settings code without opening a real Tavern chat.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createIdleReply } from '../conversation.js';
import { themeValues } from '../phone-ui.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
function setup() {
    const fields = new Map();
    const element = id => {
        if (!fields.has(id)) fields.set(id, { checked: false, focus() {} });
        return fields.get(id);
    };
    const document = { addEventListener() {}, getElementById: element, querySelector: () => null };
    const load = new Function('document', 'window', 'createIdleReply', 'extension_settings',
        source.slice(source.indexOf('const MODULE_NAME'), source.indexOf('jQuery(async () => {')) + `
        const calls = [];
        let dialog;
        persistSettingsNow = () => calls.push('save');
        renderMessages = updateHeader = () => {};
        openModal = props => { dialog = props; };
        finishClosingPhone = async () => { calls.push('exit'); };
        return {
            calls, prefs: getSettings(), setPhoneAvatar, getCharacterOverride, getRosterMeta, setRosterNickname,
            connect() {
                boundCharacterKey = 'char:card';
                getSettings().threadStore[boundCharacterKey] = { threads: [{ messages: activeThread, mainChatId: 'chat' }] };
            },
            exit() { dialog = null; requestClosePhone(); return dialog; },
        };
    `);
    return { ...load(document, document, createIdleReply, {}), element };
}

test('phone nicknames and photos stay with the selected character, my photo is shared', () => {
    const phone = setup();
    phone.setRosterNickname('a', '  奶油兔  ');
    phone.getRosterMeta('a').avatarUrl = 'stale';
    phone.setPhoneAvatar('char', 'a', 'custom');
    phone.setPhoneAvatar('user', 'b', 'mine');
    assert.equal(phone.prefs.userAvatarDataUrl, 'mine');
    assert.equal(phone.getRosterMeta('a').nickname, '奶油兔');
    assert.equal(phone.getRosterMeta('a').avatarUrl, '');
    assert.equal(phone.getCharacterOverride('a').avatarDataUrl, 'custom');
    assert.equal(phone.getCharacterOverride('b').avatarDataUrl, undefined);
    assert.equal(phone.getRosterMeta('b').nickname, '');
    phone.setPhoneAvatar('char', 'a', '');
    phone.setRosterNickname('a', ' ');
    assert.equal(phone.getCharacterOverride('a').avatarDataUrl, '');
    assert.equal(phone.getRosterMeta('a').nickname, '');
    assert.equal(phone.prefs.userAvatarDataUrl, 'mine');
});

test('only confirming an opted-out exit saves the choice, sync stays independent', async () => {
    const phone = setup();
    assert.doesNotMatch(phone.exit().bodyHtml, /填回主对话/);
    phone.connect();
    assert.match(phone.exit().bodyHtml, /填回主对话/);
    phone.element('pp-skip-exit').checked = true;
    assert.equal(phone.prefs.skipExitConfirm, false);
    assert.deepEqual(phone.calls, []);
    phone.prefs.syncMainChat = false;
    const dialog = phone.exit();
    assert.match(dialog.bodyHtml, /已关闭自动导入/);
    dialog.onOk();
    assert.deepEqual(phone.calls, ['save', 'exit']);
    assert.equal(phone.prefs.syncMainChat, false);
    assert.equal(phone.prefs.skipExitConfirm, true);
    await Promise.resolve();
    assert.equal(phone.exit(), null);
    assert.deepEqual(phone.calls, ['save', 'exit', 'exit']);
});

test('four new local font choices have full files and separate previews', () => {
    for (const font of ['notosanslight', 'notoseriflight', 'chillround', 'maiyuan']) {
        const settings = { phoneTheme: 'mint', phoneAppearance: { mint: { font } } };
        assert.equal(themeValues(settings).face, font);
        assert.equal(themeValues({ ...settings, phoneTheme: 'garden' }).face, 'wenkai');
        for (const suffix of ['', '-sample']) {
            const file = readFileSync(new URL(`../fonts/${font}${suffix}.woff2`, import.meta.url));
            assert.equal(file.toString('ascii', 0, 4), 'wOF2');
        }
    }
});
