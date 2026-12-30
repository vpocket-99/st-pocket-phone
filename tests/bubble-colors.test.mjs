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
    const minis = new Map(['ios-retro','kakao','win7'].map(id => [id, new Map()]));
    const root = {
        classList: { toggle: (key, on) => classes.set(key, on) },
        style: { setProperty: (key, value) => styles.set(key, value) },
        querySelectorAll: () => Array.from(minis, ([id, values]) => ({
            closest: () => ({dataset:{style:id}}),
            style: { setProperty: (key, value) => values.set(key, value) },
        })),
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
        ...api, settings, theme, classes, styles, minis,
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

test('gallery samples use their own bubble or sender overrides and clear stale colours', () => {
    const phone = setup({version:3, themes:{
        ink:{version:2,user:'#442211'}, 'ios-retro':{version:2,user:'#112244'},
        win7:{version:2,char:'#ae3355'},
    }});
    assert.equal(phone.minis.get('kakao').get('--pp-picked-user'), '');
    assert.equal(phone.minis.get('ios-retro').get('--pp-picked-user'), '#112244');
    assert.equal(phone.minis.get('ios-retro').get('--pp-picked-user-text'), '#fff');
    assert.equal(phone.minis.get('win7').get('--pp-picked-char'), '#ae3355');
    delete phone.settings.bubbleColors.themes.win7;
    phone.apply();
    assert.equal(phone.minis.get('win7').get('--pp-picked-char'), '');
});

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
        assert.deepEqual(phone.settings.bubbleColors, { version: 3, themes: {} });
    }
});

test('the old pair stays on the initial theme, each other theme keeps a separate pair across reloads', () => {
    const ui = setup({ version: 2, user: '#ffdddd' });
    ui.settings.phoneTheme = 'ios';
    ui.apply();
    assert.equal(ui.styles.get('--pp-picked-user'), '');
    ui.edit();
    assert.equal(ui.read('user'), ui.theme.user);
    ui.pick('char', '#abcdef');
    ui.save();
    ui.settings.phoneTheme = 'line';
    ui.apply();
    assert.equal(ui.styles.get('--pp-picked-char'), '');
    const restored = setup(structuredClone(ui.settings.bubbleColors));
    assert.equal(restored.styles.get('--pp-picked-user'), '#ffdddd');
    restored.settings.phoneTheme = 'ios';
    restored.apply();
    assert.equal(restored.styles.get('--pp-picked-char'), '#abcdef');
    assert.equal(restored.styles.get('--pp-picked-user'), '');
});

function backgrounds(items) {
    const settings = { backgroundLibrary: items, activeBackgroundId: items[0]?.id };
    const vars = new Map();
    const flags = new Set();
    const flag = (k,v) => v ? flags.add(k) : flags.delete(k);
    const box = {
        classList: { toggle:flag }, toggleAttribute:flag,
        style: {setProperty:(k,v)=>vars.set(k,v), removeProperty:k=>vars.delete(k)},
    };
    const start = source.indexOf('function getBackgroundLibrary(');
    const end = source.indexOf('function openPresetGuide',start);
    const apply = new Function('getSettings','document',source.slice(start,end)+';return applyChatBackground;')(
        ()=>settings, {getElementById:()=>box});
    return {settings,vars,flags,apply};
}

test('new and old backgrounds show the original image without a mask by default', () => {
    for(const maskTransparency of [undefined,100,105,null,'50',NaN]) {
        const ui=backgrounds([{id:'sky',dataUrl:'data:image/png;base64,test',maskTransparency}]);
        ui.apply();
        assert(ui.flags.has('pp-has-custom-bg'));
        assert.match(ui.vars.get('--pp-chat-bg-image'),/^url\("data:image/);
        assert(!ui.flags.has('data-bg-masked'));
        assert(!ui.vars.has('--pp-bg-mask-alpha'));
    }
});

test('background masks follow the selected image, survive backup and clear completely on reset', () => {
    const items = [{id:'blue',dataUrl:'blue',maskTransparency:62},
        {id:'white',dataUrl:'white',maskTransparency:0},{id:'green',dataUrl:'green'}];
    const ui=backgrounds(JSON.parse(JSON.stringify(items)));
    for(const [id,alpha] of [['blue','0.38'],['white','1'],['green',undefined],['blue','0.38']]) {
        ui.settings.activeBackgroundId=id;
        ui.apply();
        assert.equal(ui.vars.get('--pp-bg-mask-alpha'),alpha);
        assert.equal(ui.flags.has('data-bg-masked'),alpha!==undefined);
        assert.equal(ui.vars.get('--pp-chat-bg-image'),'url("'+id+'")');
    }
    for(const id of ['','removed']) {
        ui.settings.activeBackgroundId=id;
        ui.apply();
        assert.equal(ui.vars.size,0);
        assert.equal(ui.flags.size,0);
    }
});
