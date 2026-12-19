// Exercise the color dialog without opening a real Tavern session.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bubbleTextColor } from '../phone-ui.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const logic = source.slice(source.indexOf('function bubbleColorOverrides('), source.indexOf('function newLocalId('));
const editor = source.slice(source.indexOf('function openBubbleColorEditor('), source.indexOf('function ensureVoiceSettingsShape('));

function setup(bubbleColors) {
    const settings = { bubbleColors };
    const theme = { user: '#b7cee3', char: '#ffffff' };
    const classes = new Map();
    const styles = new Map();
    const root = {
        classList: { toggle: (key, on) => classes.set(key, on) },
        style: { setProperty: (key, value) => styles.set(key, value) },
    };
    const fields = {};
    const document = {
        getElementById: id => id === 'pocket-phone-root' ? root : fields[id],
        querySelector: key => fields[key],
    };
    let dialog;
    const open = props => {
        dialog = props;
        for (const role of ['user', 'char']) {
            const swatch = { style: {}, querySelector: () => ({}) };
            fields['pp-color-' + role] = Object.assign(new EventTarget(), { closest: () => swatch });
            fields['[data-color-reset="' + role + '"]'] = new EventTarget();
        }
    };
    const api = new Function('bubbleTextColor', 'document', 'openModal', 'getSettings', 'themeBubbleColors', logic + editor + `
        const toastr = null;
        function persistSettingsNow() {}
        return { edit: openBubbleColorEditor, apply: applyBubbleColorVars };
    `)(bubbleTextColor, document, open, () => settings, () => theme);
    api.apply();
    return {
        ...api, settings, theme, classes, styles,
        save: () => dialog.onOk(),
        read: role => fields['pp-color-' + role].value,
        pick(role, value) {
            const input = fields['pp-color-' + role];
            input.value = value;
            input.dispatchEvent(new Event('input'));
        },
        reset: role => fields['[data-color-reset="' + role + '"]'].dispatchEvent(new Event('click')),
    };
}

test('legacy defaults follow the current palette, but deliberately picking mint or white persists', () => {
    const phone = setup({user: '#7ddec0', char: '#ffffff'});
    phone.edit();
    assert.equal(phone.read('user'), '#b7cee3');
    phone.pick('user', '#7ddec0');
    phone.pick('char', '#ffffff');
    phone.save();
    const restored = setup(structuredClone(phone.settings.bubbleColors));
    restored.theme.char = '#fffdf6';
    restored.edit();
    for (const [role, color] of [['user', '#7ddec0'], ['char', '#ffffff']]) {
        assert.equal(restored.read(role), color);
        assert.equal(restored.classes.get('pp-custom-' + role), true);
        assert.equal(restored.styles.get('--pp-picked-' + role), color);
    }
});

test('cancel discards the draft, saving one side leaves the other following the theme', () => {
    const phone = setup({ user: '#212345', char: '#ffffff' });
    phone.edit();
    phone.pick('char', '#888888');
    phone.edit();
    assert.equal(phone.read('char'), '#ffffff');
    assert.equal(phone.styles.get('--pp-picked-user-text'), '#fff');
    phone.pick('char', '#f8cfbc');
    phone.reset('user');
    assert.equal(phone.read('user'), phone.theme.user);
    assert.equal(phone.styles.get('--pp-picked-user'), '#212345');
    phone.save();
    assert.equal(phone.classes.get('pp-custom-user'), false);
    assert.equal(phone.styles.get('--pp-picked-user'), '');
    assert.equal(phone.styles.get('--pp-picked-char-text'), '#000');
    phone.theme.user = '#dae6bf';
    phone.edit();
    assert.equal(phone.read('user'), '#dae6bf');
    assert.equal(phone.read('char'), '#f8cfbc');
});

test('empty and malformed backup colors fall back to the theme', () => {
    for (const saved of [undefined, null, {}, { user: 'invalid', char: '#abc' }]) {
        const phone = setup(saved);
        phone.edit();
        phone.save();
        assert.deepEqual(phone.settings.bubbleColors, { version: 2 });
    }
});
