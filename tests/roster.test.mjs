import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createIdleReply, isReply, cleanTextReply, recallSeenPercent } from '../conversation.js';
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
        document, window: document, createIdleReply, isReply, cleanTextReply, recallSeenPercent, extension_settings: {}, getContext: () => ctx,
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
            stopModelReply = syncComposerHint = autoGrowComposerInput = () => {};
        openModal = data => { modal = data; };
        mountPresetEditor = () => events.push('preset');
        refreshSmsUi = () => events.push('sms');
        return { sessionView, conversationRow, rememberSideRoom, showSmsAvatars, handleMoreAction, listCharacterRosterEntries, renderCharacterRoster, previewRosterAvatar, getModal: () => modal,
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

test('preview and opening target the selected session even when an unrelated branch is newer', async () => {
    const ui = setup();
    const main = { id:'a', mainChatId:'main', title:'主聊', pinned:true, updatedAt:999,
        messages:[{ role:'user', ts:10, text:'旧短信' }, { role:'meta', ts:888, text:'通知' }] };
    const branch = { id:'b', kind:'branch', title:'独立', messages:[{ role:'char', ts:20, text:'最新短信' }] };
    ui.prefs.threadStore[key] = { activeId:'a', threads:[main, branch] };
    assert.equal(ui.listCharacterRosterEntries()[0].preview, '旧短信');
    await ui.openPhoneChatForCharacter(key);
    ui.onChatContextChanged();
    assert.equal(ui.root.dataset.screen, 'sms');
    assert.equal(ui.currentRecord(), main);
    assert.equal(ui.prefs.threadStore[key].activeId, 'a');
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

test('no preset shortcut in the header, both SMS subpages retain their back arrow', () => {
    const ui = setup();
    const back = ui.node('.pocket-phone-topbar [data-tab="sms"]');
    for (const page of ['preset', 'more']) {
        ui.showView('sms');
        assert.equal(back.hidden, true);
        ui.showView(page);
        assert.equal(back.hidden, false);
    }
    ui.showView('home');
    ui.showView('preset');
    assert.equal(back.hidden, true);
    const header = phoneNavigation().split('</header>')[0];
    assert.doesNotMatch(header, /pp-sms-preset|data-tab="preset"/);
    assert.ok(header.includes(penIcon('back')));
});

test('only the current group, member DMs and mutual chats are in recent conversations',()=>{
    const ui=setup();
    const make = (id,extra={})=>({id,title:id,mainChatId:'main',group:{members:[{name:'甲'},{name:'乙'}]},messages:[],...extra});
    const group=make('group'), other=make('different');
    const dm=make('dm',{direct:true,unreadCount:2,sessionSources:['group']});
    const peek=make('peek',{spectator:true,title:'甲、乙',messages:[{role:'char',text:'测试',socialOrigin:'ref',ts:3}]});
    group.messages.push({role:'char',text:'群内',ts:2,socialChild:[{id:'peek',origin:'ref'}]});
    const loose=make('unassigned',{spectator:true});
    const foreign=make('foreign',{mainChatId:'other',direct:true,sessionSources:['group']});
    const bag=ui.prefs.threadStore[key]={activeId:'dm',threads:[group,dm,peek,loose,other,foreign]};
    const session=ui.sessionView(key,bag,'main');
    assert.equal(session.main,group);
    assert.deepEqual(session.children.map(r=>r.id),['dm','peek']);
    const row=ui.conversationRow({key,name:'测试',session});
    assert.match(row.open,/data-pw-room="group"/);
    assert.match(row.toggle,/aria-expanded="true"/);
    assert.match(row.panel,/角色互聊/);
    assert.match(row.panel,/甲和乙的私聊/);
    assert.doesNotMatch(row.panel,/different|foreign|unassigned|data-pw-create/);
    assert.equal(ui.conversationRow({key,name:'测试',session},true).panel,'');
    loose.listParentId='group';
    assert.ok(ui.sessionView(key,bag,'main').children.includes(loose));
    loose.listParentId='';
    assert.ok(!ui.sessionView(key,bag,'main').children.includes(loose));
    bag.activeId='different';
    assert.deepEqual(ui.sessionView(key,bag,'main').children,[]);
});

test('one shared legacy private conversation remains a single record under either contributing session',()=>{
    const ui=setup(), threads=[];
    const dm={id:'dm',mainChatId:'main',direct:true,group:{members:[{name:'甲'}]},messages:[]};
    for (const id of ['one','two']) {
        const source={id,mainChatId:'main',group:{members:[]},messages:[{role:'char',text:'联系',socialChild:{id:'dm',origin:id}}]};
        dm.messages.push({role:'char',text:'已联系',socialOrigin:id});
        threads.push(source);
    }
    const bag={threads:[...threads,dm],activeId:'dm'};
    const original=JSON.stringify(bag.threads);
    for(const source of threads) {
        bag.homeRootId=source.id;
        const view=ui.sessionView(key,bag,'main');
        assert.equal(view.main,source);
        assert.deepEqual(view.children,[dm]);
    }
    assert.equal(JSON.stringify(bag.threads),original);
});

test('KakaoTalk avatar choice is separate from other themes and old main chat settings',()=>{
    const ui=setup();
    ui.prefs.avatarDisplayMode='both';
    ui.root.dataset.skin='kakao';
    assert.equal(ui.showSmsAvatars(),false);
    ui.prefs.talkAvatars=true;
    assert.equal(ui.showSmsAvatars(),true);
    ui.root.dataset.skin='ios';
    ui.prefs.avatarDisplayMode='none';
    assert.equal(ui.showSmsAvatars(),false);
    ui.root.dataset.skin='kakao';
    assert.equal(ui.showSmsAvatars(),true);
});
