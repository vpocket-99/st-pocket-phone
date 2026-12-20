import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createIdleReply, isReply, recallSeenPercent } from '../conversation.js';
import { phoneNavigation, penIcon } from '../phone-ui.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const key = 'char:apple pie.png';

function setup() {
    const nodes = new Map();
    function node(id) {
        if (!nodes.has(id)) nodes.set(id, { focus() {}, replaceChildren() {} });
        return nodes.get(id);
    }
    const root = Object.assign(node('pocket-phone-root'), {
        dataset: {}, classList: { contains: () => true }, querySelector: node, querySelectorAll: () => [],
    });
    node('pp-recall-chance').reportValidity = function () {
        return this.value !== '' && Number.isInteger(Number(this.value)) && this.value >= 0 && this.value <= 100;
    };
    const document = {
        addEventListener() {}, getElementById: id => ['pp-modal', 'pp-quote-preview', 'pocket-phone-input'].includes(id) ? null : node(id), querySelectorAll: () => [],
        querySelector: selector => selector.endsWith('.pocket-phone-view.active')
            ? { getAttribute: () => root.dataset.screen } : node(selector),
    };
    const ctx = {
        characterId: null, characters: [{ avatar: 'apple pie.png', name: 'Apple',
            data: { creator_notes: '<b>你好</b><script>bad()</script>', tags: ['自然', ' 音乐 ', '<纸>'] } }, null],
        tags: [{ id: 123, name: '收藏' }, { id: 2, name: '自然' }],
        tagMap: { 'apple pie.png': ['123', '2', 'missing'] },
        getCurrentChatId: () => ctx.characterId == null ? '' : 'main',
        async selectCharacterById(id) { ctx.characterId = id; app.onChatContextChanged(); },
    };
    const deps = {
        document, window: document, createIdleReply, isReply, recallSeenPercent, extension_settings: {}, getContext: () => ctx,
        saveSettingsDebounced() {}, showHomeClock() {}, setTimeout: callback => callback(),
        requestAnimationFrame: callback => callback(),
    };
    const app = new Function(...Object.keys(deps),
        source.slice(source.indexOf('const MODULE_NAME'), source.indexOf('jQuery(async () => {')) + `
        const events = [];
        let modal;
        phoneSessionActive = true;
        persistSettingsNow = () => events.push('saved');
        stopVoice = hideBubbleMenu = syncIdleSettings = syncMoreVoiceSummary = updateHeader =
            renderMessages = syncMultilangMoreLabel = applyChatBackground = refreshFab =
            stopModelReply = restorePhonePresetWithRetry = syncComposerHint = autoGrowComposerInput = () => {};
        openModal = data => { modal = data; };
        mountStPresetUi = () => events.push('preset');
        refreshSmsUi = () => events.push('sms');
        return { handleMoreAction, listCharacterRosterEntries, renderCharacterRoster, previewRosterAvatar, getModal: () => modal,
            showView, currentRecord, openPhoneChatForCharacter, onChatContextChanged, prefs: getSettings(), events };
    `)(...Object.values(deps));
    app.prefs.characterRoster = { [key]: { name: 'old', nickname: ' 小苹果 ', lastAt: 1 } };
    return { ...app, root, ctx, node };
}

test('both tag sources and creator notes are read live, escaped and kept out of saved records', () => {
    const ui = setup();
    const before = structuredClone(ui.prefs);
    const [row] = ui.listCharacterRosterEntries();
    assert.equal(row.name, 'Apple');
    assert.equal(row.notes, '你好');
    assert.deepEqual(row.tags, ['收藏', '自然', '音乐', '<纸>']);
    ui.renderCharacterRoster();
    const html = ui.node('pp-roster-list').innerHTML;
    assert.match(html.replace(/<[^>]*>/g, ''), /Apple（小苹果）/);
    assert.match(html, /&lt;纸&gt;/);
    assert.doesNotMatch(html, /bad\(\)|<纸>/);
    ui.ctx.characters[0].data.creator_notes = '新注释';
    assert.equal(ui.listCharacterRosterEntries()[0].notes, '新注释');
    assert.deepEqual(ui.prefs, before);
});

test('empty and duplicate remarks stay hidden, removed cards keep their saved name and hidden rows stay hidden', () => {
    const ui = setup();
    ui.prefs.characterRoster[key].nickname = 'Apple';
    ui.prefs.characterRoster['char:gone'] = { name: 'old card', lastAt: 3 };
    ui.prefs.characterRoster['char:hidden'] = { name: 'hidden', lastAt: 10, hidden: true };
    const rows = ui.listCharacterRosterEntries();
    assert.deepEqual(rows.map(r => r.name), ['old card', 'Apple']);
    assert.deepEqual(rows.map(r => r.nickname), ['', '']);
    assert.deepEqual(rows[0].tags, []);
});

test('avatar preview uses the original with thumbnail fallback, respects a local photo and never selects the character', () => {
    const ui = setup();
    const img = ui.node('#pp-modal-body .pp-roster-detail img');
    ui.ctx.characters[0].data.creator_notes = 'a'.repeat(200) + '结尾';
    ui.previewRosterAvatar(key, ui.node('portrait'));
    assert.equal(img.src, '/characters/apple%20pie.png');
    assert.equal(ui.getModal().title, 'Apple（小苹果）');
    assert.match(ui.getModal().bodyHtml, /结尾/);
    img.onerror();
    assert.match(img.src, /^\/thumbnail/);
    ui.prefs.characterOverrides[key] = { avatarDataUrl: 'my-photo' };
    ui.previewRosterAvatar(key, ui.node('portrait'));
    assert.equal(img.src, 'my-photo');
    assert.equal(ui.ctx.characterId, null);
});

test('preset selection handles both early and late Tavern chat events without opening SMS', async () => {
    const ui = setup();
    ui.showView('roster', { pickFor: 'preset' });
    assert.equal(await ui.openPhoneChatForCharacter(key), true);
    ui.onChatContextChanged();
    assert.deepEqual(ui.events, ['preset']);
    assert.equal(ui.root.dataset.screen, 'preset');
    assert.equal(ui.root.dataset.pickFor, undefined);
});

test('backing out of preset selection restores the window chooser', async () => {
    const ui = setup();
    ui.showView('roster', { pickFor: 'preset' });
    ui.showView('home');
    ui.showView('roster');
    assert.equal(await ui.openPhoneChatForCharacter(key), true);
    assert.equal(ui.root.dataset.screen, 'threads');
    assert.equal(ui.node('pp-thread-title').textContent, '创建窗口');
    assert.equal(ui.node('pp-thread-list').hidden, true);
    assert.equal(ui.node('pp-thread-filter').hidden, true);
    assert.equal(ui.node('pp-thread-back').hidden, true);
    assert.deepEqual(ui.prefs.threadStore[key].threads, []);
    assert.ok(!ui.events.includes('preset'));
});

test('selecting a character opens the most recent SMS, regardless of pins, activeId or trailing notices', async () => {
    const ui = setup();
    const main = { id:'a', mainChatId:'main', title:'主聊', pinned:true, updatedAt:999,
        messages:[{ role:'user', ts:10, text:'旧短信' }, { role:'meta', ts:888, text:'通知' }] };
    const branch = { id:'b', kind:'branch', title:'独立', messages:[{ role:'char', ts:20, text:'最新短信' }] };
    ui.prefs.threadStore[key] = { activeId:'a', threads:[main, branch] };
    assert.equal(ui.listCharacterRosterEntries()[0].preview, '最新短信');
    await ui.openPhoneChatForCharacter(key);
    ui.onChatContextChanged();
    assert.equal(ui.root.dataset.screen, 'sms');
    assert.equal(ui.currentRecord(), branch);
    assert.equal(ui.prefs.threadStore[key].activeId, 'b');
    main.messages.push({ role:'user', ts:30, text:'主聊更新' });
    await ui.openPhoneChatForCharacter(key);
    assert.equal(ui.currentRecord(), main);
    assert.equal(ui.root.dataset.screen, 'sms');
    assert.equal(branch.mainChatId, '');
});

test('a new character or an old, empty auto-created window shows only creation and import', async () => {
    const ui = setup();
    ui.prefs.threads[key] = [{role:'char',text:'旧版短信'}];
    await ui.openPhoneChatForCharacter(key);
    assert.equal(ui.root.dataset.screen, 'sms');
    assert.equal(ui.currentRecord().mainChatId, 'main');
    const old = ui.currentRecord();
    ui.ctx.characters[1] = {avatar:'b.png', name:'B'};
    ui.prefs.threadStore['char:b.png'] = {activeId:'x', threads:[
        {id:'x', title:'对话 1', mainChatId:'main', updatedAt:999, messages:[{role:'meta',ts:999,text:'提示'}]},
    ]};
    ui.ctx.characterId = 1;
    ui.onChatContextChanged();
    assert.equal(ui.currentRecord(), undefined);
    assert.equal(ui.root.dataset.screen, 'threads');
    assert.equal(ui.node('pp-thread-title').textContent, '创建窗口');
    assert.equal(ui.node('pp-thread-heading').hidden, true);
    assert.equal(ui.node('pp-thread-list').hidden, true);
    assert.equal(ui.node('pp-thread-connect').disabled, false);
    await ui.openPhoneChatForCharacter(key);
    assert.equal(ui.currentRecord(), old);
    assert.equal(ui.root.dataset.screen, 'sms');
});

test('More remembers the recall percentage per character and defaults to 50% on a new card', () => {
    const ui = setup();
    ui.showView('more');
    const row = ui.node('pp-more-recall');
    const percent = ui.node('pp-recall-percent');
    assert.equal(row.hidden, true);
    ui.ctx.characterId = 0;
    ui.showView('more');
    assert.equal(row.hidden, false);
    assert.equal(percent.textContent, '50%');
    ui.handleMoreAction('recall');
    const input = ui.node('pp-recall-chance');
    assert.match(ui.getModal().bodyHtml, /value="50"/);
    assert.doesNotMatch(ui.getModal().bodyHtml, /type="range"/);
    for (const invalid of ['', '101', '-1', '0.1']) {
        input.value = invalid;
        assert.equal(ui.getModal().onOk(), false);
    }
    input.value = '37';
    ui.getModal().onClose();
    assert.equal(percent.textContent, '50%');
    assert.ok(!ui.events.includes('saved'));
    ui.handleMoreAction('recall');
    input.value = '0';
    ui.getModal().onOk();
    assert.equal(ui.prefs.characterOverrides[key].recallSeenPercent, 0);
    assert.equal(percent.textContent, '0%');
    ui.ctx.characters[1] = {avatar:'b.png', name:'B'};
    ui.ctx.characterId = 1;
    ui.showView('more');
    assert.equal(percent.textContent, '50%');
    ui.handleMoreAction('recall');
    input.value = '100';
    ui.getModal().onOk();
    assert.equal(percent.textContent, '100%');
    ui.handleMoreAction('recall');
    input.value = '23';
    ui.ctx.characterId = 0;
    ui.getModal().onOk();
    ui.showView('more');
    assert.equal(percent.textContent, '0%');
    assert.equal(ui.events.filter(e => e === 'saved').length, 2);
});

test('only SMS shows the preset shortcut, both SMS subpages have a back arrow', () => {
    const ui = setup();
    const shortcut = ui.node('.pp-sms-preset');
    const back = ui.node('.pocket-phone-topbar [data-tab="sms"]');
    for (const page of ['preset', 'more']) {
        ui.showView('sms');
        assert.equal(shortcut.hidden, false);
        assert.equal(back.hidden, true);
        ui.showView(page);
        assert.equal(shortcut.hidden, true);
        assert.equal(back.hidden, false);
    }
    ui.showView('home');
    ui.showView('preset');
    assert.equal(back.hidden, true);
    const header = phoneNavigation().split('</header>')[0];
    assert.match(header, /pp-sms-preset" data-tab="preset"/);
    assert.ok(header.includes(penIcon('back')));
});
