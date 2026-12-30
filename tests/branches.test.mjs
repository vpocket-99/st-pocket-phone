import * as TurnPreview from '../turn-preview.js';
import { linkedMessages } from '../linked-prompt.js';
import * as Calls from '../calls.js';
import * as Presets from '../preset-sync.js';
import * as Generation from '../generation.js';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../conversation.js';
import * as stickers from '../stickers.js';
import * as Groups from '../groups.js';
import * as Voice from '../voice-api.js';
import * as Branches from '../branches.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const preset = JSON.parse(readFileSync(new URL('../预设/口袋小手机预设-v1.2.json', import.meta.url)));
const key = 'char:card.png';
const noop = () => {};
const withGreeting = index => ({ ...Branches.scenes[index], opening: '手填的开场白' });

function setup(t, saved = {}, order = 100001) {
    const cfg = structuredClone(preset);
    const promptManager = {
        activeCharacter: { id: order }, serviceSettings: cfg,
        getPromptOrderForCharacter: ch => cfg.prompt_order.find(g => g.character_id === ch.id).order,
    };
    const root = { classList: { remove: noop }, dataset: {} };
    const tools = { 'pp-threads': {}, 'pp-modal': { classList: {remove: noop}, setAttribute: noop } };
    const doc = { body: root, addEventListener: noop, querySelector: () => null, confirm: () => true,
        getElementById: id => id === 'pocket-phone-root' ? root : tools[id] || null };
    const ctx = {
        characterId: 0, characters: [{ name: '小季', avatar: 'card.png', description: '一名修琴师',
            first_mes: '私密开场', scenario: '主线剧情' }],
        chat: [{ mes: '主聊短信', send_date: 10 }], name1: '用户甲', chatCompletionSettings: {preset_settings_openai:"main"},
        getCurrentChatId: () => 'main-a', getPresetManager: () => ({ getSelectedPresetName: () => '📱 sample' }),
        getTokenCountAsync: async () => 10001, getChatCompletionModel: () => 'test',
        generate: t.mock.fn(), generateQuietPrompt: t.mock.fn(), saveChat: t.mock.fn(), addOneMessage: noop,
    };
    const summarize = t.mock.fn(async () => '本段摘要');
    const requests = [];
    const world = { getWorldInfoSettings: () => ctx.worldSettings };
    const deps = { mountMemberPicker: (_, options) => options, TurnPreview, linkedMessages, TavernHost:{ getCharacterCardFields:()=>({}) }, Presets, TavernWorldInfo:world, Calls, ...rules, ...stickers, ...Voice, Groups, Branches, Generation, promptManager, user_avatar: '',
        power_user: { persona_description: '在读研究生' }, document: doc, window: doc, getContext: () => ctx,
        saveSettings: noop, saveSettingsDebounced: noop, showHomeClock: noop,
        toastr: { success: noop, info: noop, warning: noop, error: noop },
        console: { info: noop, warn: noop, error: noop }, summarize, getStringHash: () => 0,
        extension_settings: { 'st-pocket-phone': saved }, eventSource: { emit: noop }, event_types: {},
        createGenerationParameters: async (_, model, type, messages) => ({ generate_data: { messages } }),
        fetch: async (url, options) => {
            if (url === '/api/chats/get' || url === '/api/chats/group/get') {
                return new Response(JSON.stringify(ctx.readBack ?? ctx.chat));
            }
            requests.push(JSON.parse(options.body));
            if (ctx.saveFile) return ctx.saveFile(url, requests.at(-1));
            if (ctx.down) throw Error('offline');
            return new Response(JSON.stringify({ choices: [{ message: { content: ctx.reply || '<msg>支线回复</msg>' } }] }));
        },
    };
    const api = new Function(...Object.keys(deps),
        source.slice(source.indexOf('const MODULE_NAME'), source.indexOf('jQuery(async () => {')) + `
        phoneSessionActive = true;
        Object.assign(getSettings(), { phonePresetName: '📱 sample', phonePresets: { '📱 sample': {settings:promptManager.serviceSettings,orderId:promptManager.activeCharacter.id} }, apiModel: 'test', apiKey: 'dummy', apiUrl: 'https://example.invalid' });
        showView = screen => { field('pocket-phone-root').dataset.screen = screen; };
        updateHeader = renderMessages = applyChatBackground = exitPhonePresetSession = stopPhoneOverlayGuard = () => {};
        generateViaMemoryModel = summarize;
        mainChatExists = (ctx, id) => ctx.files?.includes(id);
        loadThread();
        syncMemoryPage = () => {};
        return { flushPhoneQueue, changeWindow, checkSharedExperience, openPeerRoom, removeWindow, memberScanBooks, memberScanPlan, identifyGroupMembers, socialPlan, unreadPeeks, showInboxNotice, roomPicker, collectPendingUserTexts, phoneBatch, visit:()=>{phoneVisits=new WeakMap();beginPhoneVisit(activeThread);},
            findContactRoom, findParticipantRoom, queueUserMessage, openPayForm, callContact, roomUnread, markRoomRead, usesGroupRules,
            editMember(rec,m) {
                memberFace = groupVoiceForm = () => '';
                openModal = options => document.dialog = options;
                groupMemberEditor(rec,m);
            },
            windowPayload, bindMember, getThreadPreview, autoSummarizePhoneMemory, offlineSnapshot, socialWindowOptions, saveSocialWindowOptions,
            stampSharedExperience, sharedGroupMemory, sharedPersona, buildArchive, usablePhonePart, stageFor, phoneSyncAllowed, reviewArchivedMessage,
            async build(input,end=activeThread.length) {
                return withPhoneTurnData(phoneDataForTurn(input,end),()=>assembleMessagesFromPhonePreset(new AbortController().signal));
            },
            requestCallTurn, followMissedCall, renderBubbleInnerHtml, expandedMedia, renderThinkChrome, voiceConfig, groupHeartHtml, getPhoneImportState, connectBranchOffline, withPhoneBackground, currentBranch, onChatContextChanged, loadThread, openCharacterConversation, resumeWindow, deleteBubbleAt, createNewThread, currentRecord, switchToThread, persistThread,
            listCharacterThreads, phoneDataForTurn, generateModelReply, rerollBubbleAt, clearReplyFailures, compressBranch, prepareThreadChange,
            setPhoneMemorySummary, getPhoneMemorySummary, closePhone,
            manual: () => importPhoneThreadToMainChat({ force: true }), settings: getSettings() };`
    )(...Object.values(deps));
    return { ...api, ctx, cfg, summarize, requests, root, doc, world };
}

function rounds(rec, first, end) {
    for (let i = first; i <= end; i++) {
        rec.messages.push({ role: 'user', text: '来信第' + i + '轮', ts: 7 },
            { role: 'char', text: '第' + i + '次回复', ts: 7, replyGroupId: String(i) });
    }
}

test('legacy migration preserves the one current binding and isolates formerly detached SMS', t => {
    const old = [{ role: 'user', text: '旧短信', ts: 42 }];
    const ui = setup(t, { threads: { [key]: old } });
    const main = ui.currentRecord();
    assert.equal(main.messages, old);
    assert.equal(main.mainChatId, 'main-a');
    const rec = ui.createNewThread(Branches.scenes[1]);
    ui.persistThread();
    assert.equal(ui.settings.threads[key], old);
    assert.equal(main.mainChatId, 'main-a');
    assert.equal(rec.mainChatId, '');
    ui.loadThread();
    assert.equal(ui.currentRecord(), rec);
    ui.ctx.getCurrentChatId = () => 'main-b';
    ui.loadThread({ connect: true });
    assert.equal(ui.currentRecord().mainChatId, 'main-b');
    assert.equal(ui.currentRecord().messages.length, 0);
    assert.equal(ui.switchToThread(main), false);
    ui.switchToThread(rec);
    const saved = structuredClone(ui.settings);
    const detached = { id: 'old', title: '被解绑', messages: old, mainChatId: '' };
    saved.threadStore[key].threads.push(detached);
    const fresh = setup(t, saved);
    assert.equal(fresh.currentRecord().id, rec.id);
    assert.equal(detached.kind, 'branch');
    assert.equal(fresh.switchToThread(detached), true);
    fresh.persistThread();
    assert.equal(detached.mainChatId, '');
    fresh.loadThread({ connect: true });
    assert.equal(fresh.currentRecord().id, main.id);
    assert.equal(fresh.listCharacterThreads().length, 4);
});

function activeSocialGroup(t, options = {}) {
    const source={id:'group',title:'出游群',mainChatId:'main-a',socialPersona:'name:用户甲',socialRoster:['a','b'],
        socialEnabled:true,socialCreate:true,...options,group:{members:[
            {name:'林川',profileId:'a',aliases:[],manual:true},
            {name:'小满',profileId:'b',aliases:[],manual:true}
        ],locked:true,translate:false},messages:[{role:'user',text:'我想回去',pending:true,ts:12}]};
    const threads=[source];
    const ui=setup(t,{threadStore:{[key]:{activeId:source.id,threads}}});
    ui.ctx.reply='<think>解析 <social> 示例</think>\n林川：<msg>早点休息。</msg>\n<social>{"target":1,"lines":[{"from":1,"text":"还好吗？","translation":"别带译文"}]}</social>';
    return {ui,source,threads};
}

test('enabled group routing queues unread deliveries and retracts them on a successful reroll before save',async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    const original=structuredClone(ui.cfg);
    await ui.generateModelReply(['我想回去']);
    assert.equal(ui.requests.length,1);
    assert.match(ui.requests[0].messages.map(m=>m.content).join('\n'),/可选的群外联系/);
    assert.equal(source.messages.at(-1).text,'早点休息。');
    assert.equal(threads.length,2);
    const room=threads[1];
    assert.equal(room.direct,true);
    assert.equal(room.unreadCount,1);
    assert.equal(room.messages[0].text,'还好吗？');
    assert.equal(room.messages[0].ppLocal,undefined);
    assert.equal(room.messages[0].ppQueued,true);
    assert.deepEqual(ui.cfg,original);
    assert.equal(ui.currentRecord(),source);
    ui.ctx.reply='林川：<msg>路上小心。</msg>\n<social>{"target":1,"lines":[{"from":1,"text":"重复"}]}</social>';
    await ui.generateModelReply(['我想回去'],{insertAt:1,replaceCount:1});
    assert.equal(source.messages.at(-1).text,'路上小心。');
    assert.doesNotMatch(ui.requests.at(-1).messages.map(m=>m.content).join('\n'),/可选的群外联系/);
    assert.equal(room.unreadCount,0);
    assert.equal(room.messages.length,0);
    assert.equal(await ui.flushPhoneQueue(),true);
    assert.doesNotMatch(ui.ctx.chat.at(-1).mes,/还好吗|重复/);
});

test('read social messages remain available to review after the source reply is deleted',async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    await ui.generateModelReply(['我想回去']);
    const room=threads[1];
    room.unreadCount=0;
    room.messages.push({role:'user',text:'没事。',ts:20});
    ui.deleteBubbleAt(1);
    assert.equal(source.messages.length,1);
    assert.equal(room.messages[0].socialReview,true);
    assert.equal(room.messages.at(-1).text,'没事。');
});

test('without consent, only the normal reply arrives even if a model returns a social block',async t=>{
    const {ui,source,threads}=activeSocialGroup(t,{socialEnabled:false});
    await ui.generateModelReply(['我想回去']);
    assert.equal(threads.length,1);
    assert.equal(source.messages.at(-1).text,'早点休息。');
    assert.doesNotMatch(ui.requests[0].messages.map(m=>m.content).join('\n'),/可选的群外联系/);
});

test('multiple pins sort by real SMS time and renaming does not affect the order', t => {
    const ui = setup(t);
    const main = ui.currentRecord();
    main.title = '对话 3';
    main.renamed = true;
    main.messages.push({ role: 'char', ts: 38, text: 'last' });
    ui.persistThread();
    assert.equal(main.title, '对话 3');
    const a = ui.createNewThread(withGreeting(0));
    const b = ui.createNewThread(withGreeting(1));
    a.messages[0].ts = 10;
    b.messages[0].ts = 12;
    a.pinned = b.pinned = true;
    a.updatedAt = 5000;
    assert.deepEqual(ui.listCharacterThreads().map(t => t.id), [b.id, a.id, main.id]);
});

test('the newest real SMS survives stale selection, an empty branch and a reload', t => {
    const ui = setup(t);
    const newest = ui.createNewThread(withGreeting(0));
    newest.messages[0].ts = 20;
    const older = ui.createNewThread(withGreeting(1));
    older.messages[0].ts = 10;
    older.pinned = true;
    const empty = ui.createNewThread({title:'由我先发', scene:'没有开场白'});
    const fresh = setup(t, structuredClone(ui.settings));
    fresh.openCharacterConversation();
    assert.equal(fresh.root.dataset.screen, 'sms');
    assert.equal(fresh.currentRecord().id, newest.id);
    assert.ok(fresh.listCharacterThreads().some(t => t.id === empty.id));
    assert.equal(fresh.ctx.saveChat.mock.callCount(), 0);
});

test('resuming a different main chat requires confirmation and never creates or rebinds a window', async t => {
    const ui = setup(t);
    const main = ui.currentRecord();
    main.messages.push({role:'user', text:'主聊 A', ts:10});
    ui.ctx.getCurrentChatId = () => 'main-b';
    ui.ctx.files = ['main-a','main-b'];
    ui.ctx.openCharacterChat = t.mock.fn(async id => {ui.ctx.getCurrentChatId = () => id;});
    ui.doc.confirm = () => false;
    await ui.openCharacterConversation();
    assert.equal(ui.root.dataset.screen, 'threads');
    assert.equal(ui.currentRecord(), undefined);
    assert.equal(ui.ctx.openCharacterChat.mock.callCount(), 0);
    assert.equal(main.mainChatId, 'main-a');
    assert.equal(ui.listCharacterThreads().length, 1);
    ui.doc.confirm = () => true;
    await ui.openCharacterConversation();
    assert.equal(ui.ctx.openCharacterChat.mock.callCount(), 1);
    assert.equal(ui.ctx.getCurrentChatId(), 'main-a');
    assert.equal(ui.currentRecord(), main);
    assert.equal(ui.root.dataset.screen, 'sms');
});

test('scene choices establish relationships without inventing an event or a greeting', t => {
    const ui = setup(t);
    const [stranger, lovers, anonymous, custom] = Branches.scenes;
    assert.match(stranger.scene, /刚刚认识/);
    assert.doesNotMatch(stranger.scene, /素不相识|从未留下|不评价|逐句核对|保持距离/);
    assert.match(lovers.scene, /恋人.*分隔两地/);
    assert.match(anonymous.scene, /隐瞒真实身份.*主动添加/);
    assert.match(anonymous.scene, /早已熟悉/);
    assert.match(anonymous.scene, /不安排险些说漏嘴/);
    assert.equal(custom.scene, '');
    for (const entry of [stranger, lovers, anonymous]) {
        assert.match(entry.scene, /{{char}}.*{{user}}/);
        assert.doesNotMatch(entry.scene, /兴趣小组|街景|面包店|橘猫|排班|下个月|歌单|曾在一次合作|工作或学业/);
        assert.doesNotMatch(entry.scene, /Jasper|相亲|巴厘岛|哈德逊|红发|金融课|算法|主页/);
        assert.doesNotMatch(entry.scene, /上一条观点|黑咖啡|注意力|毁了.*晚上/);
        assert.equal(entry.opening, '');
        assert.deepEqual(ui.createNewThread(entry).messages, []);
    }
    const saved = ui.createNewThread({ ...withGreeting(0), scene: '原有的自定义背景' });
    const fresh = setup(t, structuredClone(ui.settings)).currentRecord();
    assert.equal(fresh.id, saved.id);
    assert.equal(fresh.messages[0].text, '手填的开场白');
    assert.equal(fresh.scene, '原有的自定义背景');
    assert.equal(ui.requests.length, 0);
});

test('only the opening request ends with the editable first-contact instructions', () => {
    const build = (scene, branchOpening) => Branches.branchMessages({
        prompts: [{ identifier: 'input', role: 'user', content: '{{scenario}}\n{{phoneInput}}' }],
        order: [{ identifier: 'input', enabled: true }],
        user: { name: '用户甲' }, card: { name: '小季' }, scene,
        data: { branchOpening, phoneInput: branchOpening ? '' : '我先开口' },
    });
    const edited = '自定义背景\r\n  【仅角色先发时】只对 {{user}} 生效\r\n其他背景 {{char}}';
    const initial = build(edited, true);
    assert.ok(initial.at(-1).content.endsWith('只对 用户甲 生效'));
    assert.doesNotMatch(JSON.stringify(initial.slice(0, -1)), /仅角色先发时|只对/);
    assert.match(initial[0].content, /自定义背景\n其他背景 小季/);
    assert.doesNotMatch(JSON.stringify(build(edited, false)), /仅角色先发时|只对/);
    for (const [i, phrase] of [[0, '第一次交谈，请按人设自由开场'], [2, '这条私信仍须完整成立']]) {
        const background = Branches.scenes[i].scene;
        const opening = build(background, true);
        assert.equal(opening.at(-1).role, 'user');
        assert.ok(opening.at(-1).content.includes(phrase));
        assert.equal(JSON.stringify(opening).split(phrase).length, 2);
        assert.ok(!JSON.stringify(build(background, false)).includes(phrase));
    }
    for (const scene of [Branches.scenes[1].scene, '旧背景']) {
        assert.ok(build(scene, true).at(-1).content.endsWith('也不解释设定。'));
    }
});

test('a failed first contact can be retried without inserting a user SMS', async t => {
    const ui = setup(t);
    const rec = ui.createNewThread(Branches.scenes[1]);
    ui.ctx.down = true;
    await ui.generateModelReply([], { branchOpening: true });
    assert.equal(rec.messages.length, 1);
    assert.equal(rec.messages[0].replyFailed, true);
    ui.clearReplyFailures();
    ui.ctx.down = false;
    await ui.generateModelReply([], { branchOpening: true });
    assert.deepEqual(rec.messages.map(m => m.role), ['char']);
});

for (const order of [100000, 100001]) for (const transport of ['st', 'custom']) {
    test(transport + ' order ' + order + ' uses a one-time opener only in an empty branch', async t => {
        const ui = setup(t, {}, order);
        ui.settings.apiMode = transport;
        await ui.generateModelReply([], { branchOpening: true });
        assert.equal(ui.requests.length, 0);
        const rec = ui.createNewThread(Branches.scenes[0]);
        const input = ui.cfg.prompts.find(p => p.identifier === 'sms_user_input');
        input.content += '\n保留此自定义指令';
        const original = input.content;
        await ui.generateModelReply([], { branchOpening: true });
        assert.deepEqual(rec.messages.map(m => m.role), ['char']);
        const messages = ui.requests[0].messages;
        assert.equal(messages.at(-1).role, 'user');
        assert.match(messages.at(-1).content, /小季 主动发出本窗口的第一条私信/);
        assert.ok(messages.some(m => m.content.trim() === '保留此自定义指令' && m.role === input.role));
        const text = messages.map(m => m.content).join('\n');
        assert.match(text, /小季 与 用户甲 刚刚认识/);
        assert.match(messages.at(-1).content, /第一次交谈，请按人设自由开场/);
        assert.doesNotMatch(text, /仅角色先发时|不必留下任何破绽/);
        assert.doesNotMatch(text, /本轮发出的短信|<UserInput>|{{char}}|{{user}}|私密开场|主聊短信|面包店/);
        assert.equal(input.content, original);
        await ui.generateModelReply([], { branchOpening: true });
        assert.equal(ui.requests.length, 1);
        await ui.rerollBubbleAt(0);
        assert.equal(ui.requests.length, 2);
        assert.equal(rec.messages.length, 1);
        assert.doesNotMatch(JSON.stringify(ui.requests[1].messages), /支线回复/);
        rec.messages.push({ role: 'user', text: '在吗', ts: 100, pending: true });
        await ui.generateModelReply(['在吗']);
        const next = ui.requests[2].messages.map(m => m.content).join('\n');
        assert.match(next, /本轮发出的短信】\s*<UserInput>\s*在吗/);
        assert.match(next, /支线回复/);
        assert.doesNotMatch(next, /主动发出本窗口的第一条私信|第一次交谈，请按人设自由开场/);
        assert.deepEqual(rec.messages.map(m => m.role), ['char', 'user', 'char']);
    });

    test(transport + ' order ' + order + ' sends only the selected branch and no Tavern chat', async t => {
        const ui = setup(t, {}, order);
        ui.settings.apiMode = transport;
        ui.settings.voiceConnection = 'custom';
        ui.settings.activeVoiceProviderId = 'minimax';
        ui.cfg.prompts.find(p => p.identifier === 'sms_voice_minimax').content += '\n{{phoneVoice}}';
        ui.setPhoneMemorySummary('主线记忆');
        ui.currentRecord().pinnedMemory = '主线置顶';
        ui.currentRecord().messages.push({ role: 'user', text: '主线旧短信', ts: 11 });
        ui.createNewThread({ title: '另一支线', scene: '支线一秘密', opening: '另一个开场' });
        const rec = ui.createNewThread(Branches.scenes[2]);
        rec.pinnedMemory = '置顶约定';
        rec.segments.push({ id: 's', text: '段落一' }, { id: 's2', text: '停用记忆', enabled: false });
        ui.cfg.prompts.find(p => p.identifier === 'main').content += '用户手改内容{{lastMessage}}';
        let reads = 0;
        Object.defineProperty(ui.ctx, 'chat', { get() { reads++; return [{ mes: '主聊秘密' }]; } });
        rec.messages.push({ role: 'user', text: '试一下', ts: 100, pending: true });
        await ui.generateModelReply(['试一下']);
        assert.equal(ui.requests.length, 1);
        if (transport === 'custom') {
            assert.equal(ui.requests[0].max_tokens, ui.cfg.openai_max_tokens);
            assert.equal(ui.requests[0].temperature, ui.cfg.temperature);
            assert.equal(ui.requests[0].reasoning_effort, ui.cfg.reasoning_effort);
            assert.equal(ui.requests[0].stream, ui.cfg.stream_openai);
        }
        assert.doesNotMatch(JSON.stringify(ui.requests[0]), /phoneVoice|MiniMax|ElevenLabs|speech-2|当前语音配置/i);
        const text = ui.requests[0].messages.map(m => m.content).join('\n');
        assert.match(text, /<#0\.4#>/);
        assert.equal(text.split('置顶约定').length, 2);
        assert.match(text, /置顶约定[\s\S]*【短信长期记忆】\n段落一[\s\S]*<\/ChatHistory>/);
        assert.match(ui.requests[0].messages.at(-1).content,/试一下/);
        assert.doesNotMatch(text, /【置顶记忆】|{{phonePinnedMemory}}/);
        for (const word of ['主动添加', '真实身份', '用户手改内容', '修琴师', '在读研究生', '置顶约定', '段落一', '试一下']) assert.ok(text.includes(word), word);
        assert.doesNotMatch(text, /主线|主聊秘密|私密开场|支线一秘密|另一个开场|停用记忆|lastMessage/);
        assert.equal(ui.ctx.generate.mock.callCount(), 0);
        assert.equal(rec.messages.at(-1).text, '支线回复');
        assert.equal((await ui.manual()).reason, 'unlinked');
        await ui.closePhone();
        assert.equal(ui.ctx.saveChat.mock.callCount(), 0);
        assert.equal(reads, 0);
    });
}

for (const mode of ['disabled', 'detached', 'edited', 'legacy']) {
    test('branch pin slot respects preset choice: ' + mode, async t => {
        const ui = setup(t);
        const rec = ui.createNewThread({ title: '支线' });
        rec.pinnedMemory = '雨天带伞';
        rec.segments.push({ id: 'one', text: '明天去海边' });
        const id = 'pp_phone_pinned_memory';
        const entry = ui.cfg.prompts.find(e => e.identifier === id);
        const order = ui.cfg.prompt_order.find(g => g.character_id === 100001).order;
        const row = order.find(e => e.identifier === id);
        if (mode === 'disabled') row.enabled = false;
        if (mode === 'detached' || mode === 'legacy') order.splice(order.indexOf(row), 1);
        if (mode === 'legacy') ui.cfg.prompts.splice(ui.cfg.prompts.indexOf(entry), 1);
        if (mode === 'edited') {
            entry.role = 'user';
            entry.content = '提醒 {{phonePinnedMemory}}';
            order.splice(order.indexOf(row), 1);
            order.push(row);
        }
        rec.messages.push({role:'user', text:'你好', pending:true});
        await ui.generateModelReply(['你好']);
        const messages = ui.requests[0].messages;
        const text = messages.map(m => m.content).join('\n');
        assert.match(text, /明天去海边/);
        assert.equal(text.split('雨天带伞').length, ['legacy','edited'].includes(mode) ? 2 : 1);
        if (mode === 'edited') {
            assert.deepEqual(messages.find(m=>m.content==='提醒 雨天带伞'), {role:'user', content:'提醒 雨天带伞'});
            assert.match(messages.at(-1).content,/你好/);
        }
    });
}

test('an empty branch skips the whole pin instruction, even after a filled branch', async t => {
    const ui = setup(t);
    const id = 'pp_phone_pinned_memory';
    ui.cfg.prompts.find(e => e.identifier === id).content = '重要约定：{{phonePinnedMemory}}';
    const row = ui.cfg.prompt_order.find(g => g.character_id === 100001).order.find(e => e.identifier === id);
    const filled = ui.createNewThread({title:'有约定'});
    filled.pinnedMemory = '  第一天\n  第二天  ';
    const empty = ui.createNewThread({title:'无约定'});
    empty.pinnedMemory = ' \n\t ';
    for (const rec of [empty, filled, empty, filled]) {
        ui.switchToThread(rec);
        rec.messages.push({role:'user',text:'早安',pending:true});
        await ui.generateModelReply(['早安']);
        const notes = ui.requests.at(-1).messages.filter(m => m.content.includes('重要约定'));
        assert.equal(row.enabled, true); // The stored preference never reflects a temporary mute.
        assert.deepEqual(notes, rec === empty ? [] : [{role:'system', content:'重要约定：' + filled.pinnedMemory}]);
    }
});

test('connection failure never falls back to quiet generation against the main context', async t => {
    const ui = setup(t);
    const rec = ui.createNewThread(Branches.scenes[0]);
    ui.ctx.down = true;
    rec.messages.push({ role: 'user', text: 'hello', pending: true });
    await ui.generateModelReply(['hello']);
    assert.equal(ui.requests.length, 1);
    assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(), 0);
    assert.equal(rec.messages.at(-1).replyFailed, true);
    assert.equal(rec.messages.at(-2).pending, true);
});

test('exit writes a linked visit once without exporting its pinned notes or any later branch', async t => {
    const ui = setup(t);
    const main = ui.currentRecord();
    main.pinnedMemory = '只在手机中可见';
    main.messages.push({ role: 'user', text: '主线内容', ts: 100 });
    assert.match(ui.phoneDataForTurn('hi', 1).phonePinnedMemory, /只在手机中可见/);
    assert.doesNotMatch(ui.phoneDataForTurn('hi', 1).phoneMemory, /只在手机中可见/);
    assert.ok(await ui.prepareThreadChange());
    ui.createNewThread(withGreeting(0));
    assert.ok(await ui.prepareThreadChange());
    ui.switchToThread(main);
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length, 2);
    assert.match(ui.ctx.chat[1].mes, /主线内容/);
    assert.doesNotMatch(ui.ctx.chat[1].mes, /只在手机中可见|手填的开场白/);
});

test('two independent segments survive equal timestamps and reload without re-compressing old turns', async t => {
    const ui = setup(t);
    const rec = ui.createNewThread({ title: '自定义', scene: '初次见面' });
    rec.pinnedMemory = '置顶不参与压缩';
    rounds(rec, 1, 17);
    await Promise.all([ui.compressBranch(rec), ui.compressBranch(rec)]);
    assert.equal(ui.summarize.mock.callCount(), 1);
    assert.equal(rec.segments.length, 1);
    assert.equal(rec.messages.filter(m => m.archivedIn).length, 4);
    assert.doesNotMatch(ui.summarize.mock.calls[0].arguments[0], /第3轮|置顶不参与/);
    const reloaded = setup(t, structuredClone(ui.settings));
    const next = reloaded.currentRecord();
    next.segments[0].text = '前段手改';
    rounds(next, 18, 19);
    await reloaded.compressBranch(next, true);
    assert.equal(next.segments.length, 2);
    assert.match(reloaded.summarize.mock.calls[0].arguments[0], /第3轮[\s\S]*第4轮/);
    assert.doesNotMatch(reloaded.summarize.mock.calls[0].arguments[0], /第1轮|第2轮|第5轮|前段手改|置顶不参与/);
    const data = reloaded.phoneDataForTurn('新消息', next.messages.length);
    assert.equal(data.phonePinnedMemory, '置顶不参与压缩');
    assert.equal(data.phoneMemory, '前段手改\n\n本段摘要');
    assert.doesNotMatch(data.phoneHistory, /第[1234]轮/);
    assert.match(data.phoneHistory, /第5轮[\s\S]*第19轮/);
    assert.equal(next.messages.length, 38);
    assert.doesNotMatch(reloaded.phoneDataForTurn('重来', 2).phoneMemory, /前段手改|本段摘要/);
    await reloaded.compressBranch(next);
    assert.equal(next.segments.length, 2);
});

test('cancelled, stale and failed compressions never mark messages or change another window', async t => {
    const ui = setup(t);
    const rec = ui.createNewThread({ title: '甲' });
    rounds(rec, 1, 16);
    rec.autoCompress = false;
    await ui.compressBranch(rec, true);
    assert.equal(ui.summarize.mock.callCount(), 0);
    const deferred = Promise.withResolvers();
    ui.summarize.mock.mockImplementationOnce(() => deferred.promise);
    const task = ui.compressBranch(rec);
    await new Promise(resolve => setImmediate(resolve));
    const other = ui.createNewThread({ title: '乙' });
    deferred.resolve('迟到的摘要');
    await task;
    ui.switchToThread(rec);
    ui.summarize.mock.mockImplementationOnce(async () => { rec.messages[0].text = '更改'; return '旧内容'; });
    await ui.compressBranch(rec);
    ui.summarize.mock.mockImplementationOnce(async () => { throw Error('offline'); });
    await ui.compressBranch(rec);
    assert.deepEqual(other.segments, []);
    assert.deepEqual(rec.segments, []);
    assert.ok(!rec.messages.some(m => m.archivedIn));
});

test('portable files cannot carry credentials, linked bindings, fetch paths or claimable payments', () => {
    const rec = { title: '原对话', apiKey: 'secret', mainChatId: 'sensitive', pinnedMemory: '记住',
        messages: [{ role: 'user', text: '图', photoPath: 'secret', photoSummary: '照片说明', archivedIn: 's' },
            { role: 'char', text: '[转账] 10元', payment: { id: 'secret', cents: 1000 } }],
        segments: [{ id: 's', text: '已归档' }] };
    const file = Branches.exportThread(rec, '甲');
    assert.doesNotMatch(JSON.stringify(file), /secret|sensitive/);
    file.thread.mainChatId = 'fake';
    file.thread.messages[0].payment = { cents: 10000 };
    const imported = Branches.importThread(file, 'new-id');
    assert.equal(imported.id, 'new-id');
    assert.equal(imported.mainChatId, '');
    assert.equal(imported.kind, 'branch');
    assert.equal(imported.pinnedMemory, '记住');
    assert.equal(imported.messages[0].archivedIn, 's');
    assert.ok(!imported.messages.some(m => m.payment || m.photoPath));
    assert.throws(() => Branches.importThread({ type: 'invalid' }, 'i'));
    file.thread.messages.push({ role: 'system', text: 'foreign' });
    assert.throws(() => Branches.importThread(file, 'i'));
});

test('another linked window switches the host only when its file still exists', async t => {
    const ui = setup(t);
    const a = ui.currentRecord();
    ui.ctx.getCurrentChatId = () => 'main-b';
    ui.loadThread();
    const b = ui.currentRecord();
    ui.ctx.openCharacterChat = t.mock.fn(async id => { ui.ctx.getCurrentChatId = () => id; });
    await ui.resumeWindow(a);
    assert.equal(ui.ctx.openCharacterChat.mock.callCount(), 0);
    assert.equal(ui.currentRecord(), b);
    ui.ctx.files = ['main-a', 'main-b'];
    await ui.resumeWindow(a);
    assert.equal(ui.ctx.openCharacterChat.mock.callCount(), 1);
    assert.equal(ui.currentRecord(), a);
    assert.equal(b.mainChatId, 'main-b');
});

test('a greeting counts as a bubble, deleted source messages pause just their own summary', async t => {
    const ui = setup(t);
    const rec = ui.createNewThread(withGreeting(0));
    rounds(rec, 1, 14);
    await ui.compressBranch(rec, true);
    assert.equal(ui.summarize.mock.callCount(), 0);
    rounds(rec, 15, 15);
    await ui.compressBranch(rec, true);
    rounds(rec, 16, 16);
    await ui.compressBranch(rec, true);
    assert.equal(rec.segments.length, 2);
    rec.segments[0].text = '原文待核对';
    ui.deleteBubbleAt(0);
    assert.equal(rec.segments[0].review, true);
    assert.equal(rec.segments[0].enabled, false);
    assert.equal(ui.phoneDataForTurn('继续', rec.messages.length).phoneMemory, '本段摘要');
});

function offlineFixture(t, order = 100001) {
    const ui = setup(t, {}, order);
    const source = ui.currentRecord();
    const rec = ui.createNewThread({title:'车站',scene:'{{user}}在车站等{{char}}\n【仅角色先发时】已过期开场',opening:''});
    rec.segments.push({id:'one',text:'周五见面'}, {id:'two',text:'禁用记忆',enabled:false});
    rec.pinnedMemory = '本机置顶内容';
    rec.messages.push({role:'user', text:'早期短信',archivedIn:'one',ts:1},
        {role:'char', text:'旧事',archivedIn:'two',ts:2},
        {role:'user', text:'真的来吗',ts:3},
        {role:'char', text:'不能显示',ts:4,recall:'char'},
        {role:'char', text:'我到了',ts:5,thinking:'单独解读',heart:'未发送'});
    ui.ctx.getRequestHeaders = () => ({});
    ui.ctx.saveFile = async (url, payload) => {
        ui.url = url;
        ui.file = structuredClone(payload);
        return {ok: !ui.ctx.down};
    };
    ui.ctx.openCharacterChat = async id => {
        ui.ctx.getCurrentChatId = () => id;
        ui.ctx.chatMetadata = ui.file.chat[0].chat_metadata;
        ui.ctx.chat = ui.file.chat.slice(1);
        ui.onChatContextChanged();
    };
    return {ui, source, rec};
}

test('offline moves only this branch to a fresh linked chat, then writes new SMS just once', async t => {
    const {ui, source, rec} = offlineFixture(t);
    const before = structuredClone(ui.ctx.chat);
    const original = ui.ctx.chat;
    await Promise.all([ui.connectBranchOffline(rec), ui.connectBranchOffline(rec)]);
    assert.equal(ui.url, '/api/chats/save');
    assert.equal(ui.requests.length, 1);
    assert.deepEqual(original, before);
    assert.equal(source.mainChatId,'main-a');
    assert.equal(ui.currentRecord(), rec);
    assert.equal(ui.currentBranch(), null);
    assert.equal(rec.mainChatId,ui.file.file_name);
    assert.equal(ui.file.avatar_url,'card.png');
    assert.equal(ui.file.chat[0].chat_metadata.scenario, '用户甲在车站等小季');
    assert.equal(ui.ctx.chat.length,1);
    const text = ui.ctx.chat[0].mes;
    assert.match(text,/周五见面[\s\S]+真的来吗[\s\S]+我到了/);
    assert.doesNotMatch(text,/主聊短信|私密开场|本机置顶内容|禁用记忆|早期短信|旧事|不能显示|未发送|单独解读/);
    assert.equal(ui.getPhoneMemorySummary(),'周五见面');
    assert.equal(ui.phoneDataForTurn('',rec.messages.length).phoneHistory.includes('旧事'), false);
    assert.equal(ui.phoneDataForTurn('',rec.messages.length).phonePinnedMemory,'本机置顶内容');
    await ui.manual();
    assert.equal(ui.ctx.chat.length,1);
    rec.messages.push({role:'user',text:'你在哪儿',ts:6});
    await ui.manual();
    assert.equal(ui.ctx.chat.length,2);
    assert.match(ui.ctx.chat[1].mes,/你在哪儿/);
    assert.doesNotMatch(ui.ctx.chat[1].mes,/我到了/);
    const payload = Branches.exportThread(rec,'小季',ui.getPhoneMemorySummary());
    assert.equal(payload.thread.segments.length,1);
    assert.equal(payload.thread.messages.at(-2).heart,'未发送');
});

test('save or load failure retains the branch and retry reopens the already saved file', async t => {
    const {ui, rec} = offlineFixture(t);
    ui.ctx.down = true;
    await ui.connectBranchOffline(rec, true);
    assert.equal(ui.currentBranch(),rec);
    const open = ui.ctx.openCharacterChat;
    ui.ctx.down = false;
    ui.ctx.openCharacterChat = async () => {};
    await ui.connectBranchOffline(rec, true);
    assert.equal(rec.mainChatId,'');
    assert.equal(ui.currentBranch(),rec);
    ui.ctx.openCharacterChat = open;
    await ui.connectBranchOffline(rec, true);
    assert.equal(ui.requests.length,2);
    assert.equal(rec.mainChatId,ui.file.file_name);
    assert.match(ui.ctx.chat[0].mes,/本机置顶内容/);
});

test('switching chats during file creation never binds the stale branch', async t => {
    const {ui, rec} = offlineFixture(t);
    ui.ctx.saveFile = async () => {
        ui.ctx.getCurrentChatId = () => 'unrelated';
        return {ok: true};
    };
    await ui.connectBranchOffline(rec);
    assert.equal(ui.currentBranch(),rec);
    assert.equal(rec.mainChatId,'');
    assert.equal(ui.ctx.chat[0].mes, '主聊短信');
});

test('a linked branch supplies its editable scene exactly once with either Tavern prompt order', async t => {
    const {ui,rec} = offlineFixture(t);
    await ui.connectBranchOffline(rec);
    const data = () => ui.phoneDataForTurn('现在呢',rec.messages.length);
    const scene = '用户甲在车站等小季';
    assert.equal(data().offlineScene,scene);
    const rendered = rows => ui.withPhoneBackground(rows,data()).map(x=>x.content).join('\n');
    for (const rows of [[], [{role:'system',content:'[背景] '+scene}]]) {
        assert.equal(rendered(rows).split(scene).length,2);
    }
    ui.ctx.chatMetadata.scenario = '新背景';
    assert.match(rendered([]),/新背景/);
    ui.ctx.chatMetadata.scenario = '';
    assert.doesNotMatch(rendered([]),/新背景|车站/);
});

test('a group handoff creates and registers a distinct group file before opening it', async t => {
    const ui = setup(t);
    ui.ctx.groupId = 'room';
    const group = {id:'room',name:'测试群聊',chats:['main-a']};
    ui.ctx.groups = [group];
    ui.loadThread();
    const rec = ui.createNewThread(withGreeting(1));
    ui.ctx.getRequestHeaders = () => ({});
    let file, endpoint;
    ui.ctx.saveFile = async (url, payload) => {
        endpoint = url;
        file = payload;
        return {ok:true};
    };
    ui.ctx.openGroupChat = async (room, id) => {
        if (room !== group.id || !group.chats.includes(id)) throw Error();
        ui.ctx.getCurrentChatId = () => id;
        ui.ctx.chat = file.chat.slice(1);
    };
    await ui.connectBranchOffline(rec);
    assert.equal(endpoint, '/api/chats/group/save');
    assert.equal(rec.mainChatId,file.id);
    assert.deepEqual(group.chats,['main-a',file.id]);
});

for (const order of [100000,100001]) test('group uses separate rules, preserves both saved orders, no voices in prompt ' + order, async t => {
    const ui = setup(t, {}, order);
    const rec = ui.createNewThread(Groups.scenes[0]);
    const profile = { name:'小林', language:'ja', voiceMinimax:'member-id' };
    ui.settings.characterOverrides[key] = { voiceMinimax:'card-id',groupProfiles:[profile] };
    rec.group = { members:[{name:'小林',aliases:['小川']}], voiceMinimax:'group-id', locked:true };
    const prompt = ui.cfg.prompts.map(p=>p.content);
    const orders = ui.cfg.prompt_order.map(o=>o.order.map(e=>e.identifier));
    ui.ctx.reply = '<thinking>这是一句轻快的问候。</thinking>\n<心理话>小林：早安。</心理话>\n小川：<voice>はい</voice>\n用户甲：<msg>不应显示</msg>\n陌生人：<msg>不应显示</msg>';
    await ui.generateModelReply([], { branchOpening:true });
    assert.equal(ui.requests.length,1);
    const text = ui.requests[0].messages.map(m=>m.content).join('\n');
    assert.match(text,/小林.*小川.*日语/);
    assert.match(text,/群内成员主动开场/);
    assert.match(text,/正文开头 @用户甲 或 @群成员/);
    assert.match(text,/<thinking>我是 Venus。.*各位发言人.*<\/thinking>/);
    assert.equal((text.match(/<thinking>/g) || []).length,1);
    const buttons = ui.renderThinkChrome(rec.messages[0]);
    assert.match(buttons,/data-think-toggle="thinking".*?思考/s);
    assert.match(buttons,/data-think-toggle="heart".*?心理话/s);
    assert.equal(rec.messages[0].thinking,'这是一句轻快的问候。');
    assert.equal(rec.messages[0].heart,'小林：早安。');
    assert.doesNotMatch(ui.phoneDataForTurn('好',1).phoneHistory,/轻快的问候|早安/);
    assert.doesNotMatch(text,/member-id|group-id|card-id|正在手机上私聊|正文不加署名|第一条私信|主聊短信/);
    assert.deepEqual(ui.cfg.prompts.map(p=>p.content),prompt);
    assert.deepEqual(ui.cfg.prompt_order.map(o=>o.order.map(e=>e.identifier)),orders);
    assert.deepEqual(rec.messages.map(m=>m.speaker),['小林']);
    assert.match(ui.phoneDataForTurn('好',1).phoneHistory,/小林: \[语音\] はい/);
    const voice = () => ui.voiceConfig('minimax','custom',rec.messages[0]).voiceId;
    assert.equal(voice(),'member-id');
    delete profile.voiceMinimax;
    assert.equal(voice(),'group-id');
    delete rec.group.voiceMinimax;
    assert.equal(voice(),'card-id');
    profile.avatarDataUrl='image-data';
    rec.group.showAvatars = true;
    const heart = ui.groupHeartHtml('小川：不想说。\n小林：<秘密>');
    assert.match(heart,/小林/);
    assert.doesNotMatch(heart,/img|avatar|image-data|<秘密>/);
});

test('private and two linked groups keep independent summaries, pins, imports and transcripts across reload', async t => {
    const ui = setup(t);
    const main = ui.currentRecord();
    ui.setPhoneMemorySummary('私聊记忆');
    const groups = [];
    for (const title of ['甲群','乙群']) {
        const rec = ui.createNewThread({title,scene:''});
        rec.group = {members:[]};
        delete rec.kind;
        rec.mainChatId = main.mainChatId;
        ui.switchToThread(rec);
        rec.pinnedMemory = title + '置顶';
        ui.setPhoneMemorySummary(title + '摘要');
        rec.messages.push({role:'char',speaker:'阿明',text:'周五见',ts:123});
        assert.equal(ui.getPhoneImportState().lastMsgTs,0);
        assert.equal(await ui.prepareThreadChange(),true);
        assert.equal(ui.getPhoneImportState().lastMsgTs,0);
        assert.equal(await ui.flushPhoneQueue(),true);
        assert.equal(ui.getPhoneImportState().lastMsgTs,123);
        assert.match(ui.ctx.chat.at(-1).mes, new RegExp(title+'.*\\n<phone>\\n阿明: 周五见'));
        groups.push(rec);
    }
    assert.notEqual(groups[0].group.importState,groups[1].group.importState);
    const again = setup(t,structuredClone(ui.settings));
    assert.equal(again.getPhoneMemorySummary(),'乙群摘要');
    again.loadThread({connect:true});
    assert.equal(again.currentRecord().id,main.id);
    assert.equal(again.getPhoneMemorySummary(),'私聊记忆');
    assert.equal(again.getPhoneImportState().lastMsgTs,0);
    for (const item of again.listCharacterThreads().filter(r=>r.group)) {
        again.switchToThread(item);
        assert.equal(again.getPhoneMemorySummary(),item.title+'摘要');
        assert.equal(again.phoneDataForTurn('hi',1).phonePinnedMemory,item.title+'置顶');
        assert.equal(again.getPhoneImportState().lastMsgTs,123);
    }
});

for (const order of [100000,100001]) test('group hearts use one shared block and switch independently of reading '+order, async t => {
    const ui = setup(t, {}, order);
    const rec = ui.createNewThread(Groups.scenes[0]);
    rec.group = {members:[]};
    const rows = ui.cfg.prompt_order.find(g=>g.character_id===order).order;
    const slot = id=>rows.find(row=>row.identifier==='pp_group_'+id);
    slot('thinking').groupEnabled = false;
    const hearts = '甲：偏偏没叫我。\n乙：总算等到这句了。';
    ui.ctx.reply = '<心理话>\n'+hearts+'\n</心理话>\n甲：<msg>好的</msg>\n乙：<msg>好呀</msg>';
    await ui.generateModelReply([], {branchOpening:true});
    const prompt = () => ui.requests.at(-1).messages.map(m=>m.content).join('\n');
    assert.ok(prompt().includes(Groups.rules.heart.replaceAll('{{user}}','用户甲')));
    assert.equal(prompt().match(/<心理话>/g)?.length,1);
    assert.doesNotMatch(prompt(),/【心理话】|<thinking>/);
    assert.deepEqual(rec.messages.map(m=>m.heart).filter(Boolean),[hearts]);
    slot('heart').groupEnabled = false;
    slot('thinking').groupEnabled = true;
    rec.messages.push({role:'user',text:'收到',pending:true});
    ui.ctx.reply = '甲：<msg>好</msg>';
    await ui.generateModelReply(['收到']);
    assert.equal(ui.requests.length,2);
    assert.match(prompt(),/<thinking>/);
    assert.doesNotMatch(prompt(),/【群聊心理话】|<心理话>|偏偏没叫我|总算等到这句了/);
});

for (const order of [100000,100001]) test('group translation has its own language variables and respects both switches '+order, async t => {
    const ui = setup(t, {}, order);
    const rec = ui.createNewThread(Groups.scenes[1]);
    rec.group = {members:[],language:'en'};
    ui.settings.characterOverrides[key] = {groupProfiles:[{name:'甲',language:'ja'},{name:'乙',language:'ko'}]};
    ui.ctx.reply = '甲：<msg>早</msg>';
    const rows = ui.cfg.prompt_order.find(g=>g.character_id===order).order;
    const slot = id=>rows.find(row=>row.identifier==='pp_group_'+id);
    const ask = async () => {
        rec.messages.push({role:'user',text:'你好',pending:true});
        await ui.generateModelReply(['你好']);
        const text=ui.requests.at(-1).messages.map(m=>m.content).join('\n');
        assert.doesNotMatch(text,/{{(?:phoneGroup\w+|Language)}}/);
        return text;
    };
    assert.match(await ask(),/【群聊翻译】\n群默认语言为「英语」。.*「无」/);
    rec.group.members = [
        {name:'甲',language:'fr',aliases:[]},{name:'乙',aliases:['小乙']},
        {name:'丙',language:'en',aliases:[]},{name:'丁',aliases:[],language:'自定义语'},
    ];
    slot('members').groupEnabled=false;
    const mixed=await ask();
    assert.match(mixed,/【群聊翻译】\n群默认语言为「英语」。.*「甲（法语）、乙（韩语）、丁（自定义语）」/);
    assert.doesNotMatch(mixed,/甲（日语）|丙（英语）|小乙/);
    for (const tag of ['msg','voice','ima']) assert.ok(mixed.includes('</i18n></'+tag+'>'));
    slot('members').groupEnabled=true;
    rec.group.translate=false;
    const off=await ask();
    assert.match(off,/甲 · 法语\n乙（别名 小乙） · 韩语\n丙 · 英语/);
    assert.doesNotMatch(off,/【群聊翻译】/);
    rec.group.translate=true;
    slot('translation').groupEnabled=false;
    assert.doesNotMatch(await ask(),/【群聊翻译】/);
});

test('inline mentions highlight both sides, aliases and the longest matching group name only', t => {
    const ui = setup(t);
    const rec = ui.createNewThread(Groups.scenes[0]);
    const render = ui.renderBubbleInnerHtml;
    const mark = name => '<span class="pp-mention">'+name+'</span>';
    const msg = {role:'user',text:'问问@林川，＠小川 @Ann Lee @林！'};
    assert.equal(render(msg),msg.text);
    rec.group = { members:[
        {name:'林',aliases:[]},{name:'林川',aliases:['小川']},
        {name:'Ann',aliases:['Ann Lee']},{name:'A&B',aliases:['A.+']},
    ] };
    const before = structuredClone(msg);
    assert.equal(render(msg),'问问'+mark('@林川')+'，'+mark('＠小川')+' '+mark('@Ann Lee')+' '+mark('@林')+'！');
    assert.deepEqual(msg,before);
    const literal = 'hi@Ann.com a@Ann @Anna https://site.example/@Ann @未知 @';
    assert.equal(render({role:'char',text:literal}),literal);
    assert.equal(render({role:'char',text:'<b>@A&B</b> @A.+'}),'&lt;b&gt;'+mark('@A&amp;B')+'&lt;/b&gt; '+mark('@A.+'));
    const reply = {role:'char',text:'@用户甲 hello<i18n>@用户甲 你好</i18n>'};
    assert.equal(render(reply).split(mark('@用户甲')).length,3);
    const voice = {role:'voice',text:'[softly] @林川 早安'};
    ui.expandedMedia.add(voice);
    assert.ok(render(voice).includes(mark('@林川')));
    assert.equal(rules.messageContent(voice),'[语音] @林川 早安');
    assert.ok(render({...msg,quote:{name:'林',text:'@用户甲 在吗'}}).includes(mark('@用户甲')));
    delete rec.group;
    assert.equal(render(msg),msg.text);
});

for (const group of [false,true]) for (const order of [100000,100001]) test('isolated card lore at request boundary, group='+group+' order='+order,async t=>{
    const ui=setup(t,{},order);
    const rec=ui.createNewThread(group ? Groups.scenes[0] : Branches.scenes[0]);
    if (group) rec.group = {members:[{name:'小林',aliases:['阿林']},{name:'小季',aliases:[]}]};
    const {ctx}=ui;
    ctx.characters[0].data={extensions:{world:'mainBook'}};
    ctx.worldSettings={world_info_include_names:true,world_info_recursive:true,world_info_depth:2,
        world_info:{charLore:[{name:'card',extraBooks:['extra','mainBook']},{name:'other',extraBooks:['wrong']}] }};
    ctx.chatMetadata={world_info:'chatBook',timedWorldInfo:{sticky:{private:'主聊秘密'}}};
    ctx.extensionPrompts={note:{scan:true,value:'主聊注释'}};
    const initial=structuredClone(ctx.chatMetadata);
    const books=[];
    ctx.getTokenCountAsync=async text=>text.length;
    ctx.loadWorldInfo=async name=>{
        books.push(name);
        return {entries:(name==='mainBook' ? [
            {constant:true,content:'常驻{{char}}，年龄34岁，{{user}}',position:0},
            {constant:true,content:'禁用信息',disable:true},
            {key:['主聊短信','主聊注释','主线剧情','未来内容'],content:'串线'},
            {key:['/几岁|多大/u'],selective:true,keysecondary:['用户甲'],content:'本轮命中'},
            {key:['本轮命中'],content:'递归命中'},
            {key:['一名修琴师'],matchCharacterDescription:true,content:'卡片命中'},
            {constant:true,content:'宏{{lastMessage}} {{getvar::secret}}'},
        ]:[{constant:true,content:'附加世界书'}]).map((e,uid)=>({uid,position:1,order:100,...e}))};
    };
    ctx.reply=(group?'小林：':'')+'<msg>[softly]34岁(laughs)<i18n>三十四岁。</i18n></msg>';
    const text=group?'＠阿林 你多大了啊':'你多大了啊';
    rec.messages.push({role:'user',text,pending:true,quote:{user:'用户甲',text:'@小季',name:'小林',group}});
    await ui.generateModelReply([rules.messageContent(rec.messages.at(-1))]);
    assert.deepEqual(books,['mainBook','extra']);
    assert.equal(ui.requests.length,1);
    const prompt=ui.requests[0].messages.map(m=>m.content).join('\n');
    for (const item of ['常驻小季，年龄34岁，用户甲','本轮命中','递归命中','卡片命中','附加世界书','宏用户甲回复',text]) assert.ok(prompt.includes(item),item);
    assert.doesNotMatch(prompt,/主聊秘密|主聊注释|串线|禁用信息|主线剧情|主聊短信|getvar::|{{phoneGroupMentions}}/);
    assert.deepEqual(ctx.chatMetadata,initial);
    assert.equal(ctx.generate.mock.callCount(),0);
    if (group) {
        assert.match(prompt,/【本轮用户直接点名】第1条 → 小林/);
        assert.doesNotMatch(prompt,/→ 小季|→ 小林、/);
    } else assert.doesNotMatch(prompt,/本轮用户直接点名/);
    assert.equal(rec.messages.at(-1).text,'34岁<i18n>三十四岁。</i18n>');
    const rows=ui.cfg.prompt_order.find(g=>g.character_id===order).order;
    rows.find(e=>e.identifier==='worldInfoBefore').enabled=false;
    rec.messages.push({role:'user',text:'现在呢',pending:true});
    await ui.generateModelReply(['现在呢']);
    const next=ui.requests.at(-1).messages.map(m=>m.content).join('\n');
    assert.doesNotMatch(next,/常驻小季|本轮用户直接点名|本轮命中|递归命中/);
    assert.match(next,/附加世界书/);
});

test('old ordinary replies strip sound cues in display and history without modifying storage or user messages',t=>{
    const ui=setup(t);
    const rec=ui.createNewThread(Groups.scenes[0]);
    rec.group={members:[{name:'林川',aliases:[]}]};
    const text='@林川 怒ってる。\n(laughs)<i18n>生气了。(sighs)</i18n>';
    const m={role:'char',speaker:'林川',text};
    rec.messages.push(m);
    const html=ui.renderBubbleInnerHtml(m);
    assert.match(html,/pp-mention/);
    assert.match(html,/生气了。/);
    assert.doesNotMatch(html+ui.phoneDataForTurn('好',1).phoneHistory,/laughs|sighs/);
    assert.equal(m.text,text);
    assert.match(ui.renderBubbleInnerHtml({role:'user',text}),/laughs/);
});

for (const group of [false,true]) test('independent phone clock for openings and historical rerolls, group='+group,async t=>{
    const ui=setup(t,{realTimeAwareness:true});
    const rec=ui.createNewThread(group?Groups.scenes[0]:Branches.scenes[0]);
    if(group)rec.group={members:[]};
    ui.ctx.reply=(group?'阿林：':'')+'<msg>你好</msg>';
    await ui.generateModelReply([],{branchOpening:true});
    const prompt=()=>ui.requests.at(-1).messages.map(m=>m.content).join('\n');
    assert.equal(prompt().match(/\[\d{4}-\d\d-\d\d 周. \d\d:\d\d\]/g)?.length,1);
    assert.doesNotMatch(prompt(),/用户本地时间|已过|报时|跨日/);
    const at=new Date(2024,8,20,22,3).getTime();
    rec.messages[0].ts=at-47*60000;
    rec.messages.push({role:'user',text:'在吗',ts:at-1000},{role:'char',text:'在',ts:at,replyGroupId:'old'},
                      {role:'user',text:'还有明天',ts:at+86400000});
    await ui.rerollBubbleAt(2);
    assert.equal(ui.requests.length,2);
    assert.equal(prompt().split('2024-09-20').length,2);
    assert.match(prompt(),/\[2024-09-20 周五 21:16\]/);
    assert.match(prompt(),/\[22:03\] 【用户甲 本轮发出的短信】\n<UserInput>\n在吗/);
    assert.doesNotMatch(prompt(),/用户本地时间|距本窗口|已过|间隔原因|报时/);
    assert.doesNotMatch(JSON.stringify(ui.requests.at(-1).messages),/还有明天/);
    assert.doesNotMatch(JSON.stringify(rec.messages)+JSON.stringify(ui.cfg.prompts),/用户本地时间|21:16|22:03/);
});

test('a new exchange uses the last visible SMS clock, with exact time for direct questions only', async t=>{
    const now=new Date(2026,11,22,22,53).getTime();
    t.mock.timers.enable({apis:['Date'],now});
    const ui=setup(t,{realTimeAwareness:true});
    const rec=ui.createNewThread(Branches.scenes[0]);
    rec.messages.push({role:'char',text:'晚安',ts:now-4*3600000},{role:'user',text:'我回来啦',ts:now-5*60000});
    const ask=async text=>{
        rec.messages.push({role:'user',text,pending:true,ts:Date.now()});
        await ui.generateModelReply([text]);
        return ui.requests.at(-1).messages.map(m=>m.content).join('\n');
    };
    const first=await ask('我在啦');
    assert.match(first,/\[2026-12-22 周二 18:53\] 小季: 晚安/);
    assert.match(first,/\[22:48\] 用户甲: 我回来啦/);
    assert.doesNotMatch(first,/22:53|用户本地时间|已过|报时/);
    const second=await ask('现在几点了');
    assert.equal(second.split('2026-12-22').length,2);
    assert.match(second,/\[22:53\] 【用户甲 本轮发出的短信】/);
    ui.settings.smsHistoryCount=0;
    assert.match(await ask('好的'),/\[2026-12-22 周二 22:53\] 【用户甲 本轮发出的短信】/);
    ui.settings.realTimeAwareness=false;
    ui.settings.smsHistoryCount=50;
    assert.doesNotMatch(await ask('几点啦'),/2026-12-22|22:53|22:48/);
});

test('call previews real SSE chunks and retries only explicit stream rejection',async t=>{
    const ui=setup(t);
    ui.createNewThread(Branches.scenes[0]);
    const send=preview=>ui.requestCallTurn({kind:'dial',input:'来电',historyEnd:0},new AbortController().signal,preview);
    const frames=['{接听}\n<通话>喂','？</通话>'].map(content=>
        'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n');
    ui.ctx.saveFile=()=>new Response(frames.join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
    const seen=[];
    assert.equal((await send(text=>seen.push(text))).text,'喂？');
    assert.deepEqual(seen,['喂','喂？']);
    ui.ctx.saveFile=(_,body)=>body.stream
        ? Response.json({error:{message:'streaming is not supported'}},{status:400})
        : Response.json({choices:[{message:{content:'<通话>你好</通话>'}}]});
    assert.equal((await send()).text,'你好');
    assert.deepEqual(ui.requests.map(r=>r.stream),[true,true,false]);
});

test('call sound switch controls the actual prompt and consecutive replies without changing old rows',async t=>{
    const ui=setup(t);
    const rec=ui.createNewThread(Branches.scenes[0]);
    const prev={role:'char',callId:'call-one',text:'刚到车站。',sound:'广播里传来报站声。',ts:10};
    rec.messages.push(prev);
    ui.ctx.reply='<通话><声音>列车进站了。</声音>我上车了。</通话>';
    const send=async sounds=>{
        ui.settings.calls={sounds};
        const res=await ui.requestCallTurn({kind:'talk',input:'上车没？',historyEnd:1},new AbortController().signal);
        const prompt=ui.requests.at(-1).messages.map(m=>m.content).join('\n');
        assert.equal(res.text,'我上车了。');
        assert.match(prompt,/刚到车站/);
        if(sounds){
            assert.match(prompt,/<声音>描述<\/声音>/);
            assert.match(prompt,/广播里传来报站声/);
            assert.equal(res.sound,'列车进站了。');
        }else{
            assert.doesNotMatch(prompt,/<声音>|音效名词|广播里传来报站声|省略声音/);
            assert.equal(res.sound,'');
        }
    };
    await send(true);
    await send(false);
    await send(true);
    assert.equal(prev.sound,'广播里传来报站声。');
});

for (const order of [100000,100001]) for (const transport of ['st','custom']) {
    test(transport + ' call keeps branch, pin, character, style and order '+order+' without editing SMS', async t=>{
        const ui = setup(t,{},order);
        const rec = ui.createNewThread(Branches.scenes[0]);
        rec.pinnedMemory='约好周五见';
        rec.segments = [{id:'earlier',text:'在南门等'}, {id:'off',text:'停用的摘要',enabled:false}];
        rec.messages.push({role:'char',text:'你到了吗',callId:'call-one',ts:10,thinking:'仅供回看的思考',heart:'仅供回看的心声'});
        ui.settings.calls={speech:'只说一句口语'};
        ui.settings.apiMode=transport;
        ui.ctx.reply='<声音>雨声</声音><通话>带伞了吗？</通话>';
        const old=structuredClone(ui.cfg);
        const result=await ui.requestCallTurn({kind:'talk',input:'出门了',historyEnd:1},new AbortController().signal);
        assert.equal(result.text,'带伞了吗？');
        assert.equal(ui.requests[0].stream,true);
        assert.equal(result.sound,'雨声');
        const prompt=ui.requests[0].messages.map(m=>m.content).join('\n');
        for (const word of ['只说一句口语','约好周五见','在南门等','修琴师','你到了吗','出门了','是否接通以本轮事件为准','[电话]']) assert.ok(prompt.includes(word),word);
        assert.doesNotMatch(prompt,/停用的摘要|仅供回看的|主线剧情|主聊短信|通常 2 至 6 条|每个气泡的长短|<转账>|<红包>/);
        assert.deepEqual(ui.cfg,old);
        ui.ctx.reply='<msg>收到了</msg>';
        rec.messages.push({role:'user',text:'又下雨了',ts:20,pending:true});
        await ui.generateModelReply(['又下雨了']);
        const next=ui.requests[1].messages.map(m=>m.content).join('\n');
        assert.match(next,/\[电话\] 你到了吗/);
        assert.doesNotMatch(next,/仅供回看的/);
        assert.match(next,/通常 2 至 6 条/);
        assert.doesNotMatch(next,/只说一句口语/);
    });
}

for (const order of [100000,100001]) {
    test('linked SMS keeps every floor through 18 RP turns and four SMS requests, order '+order, async t => {
        const {ui,rec}=offlineFixture(t,order);
        rec.scene='最初是匿名好友';
        ui.settings.smsHistoryCount=1;
        const rule = id => ui.cfg.prompts.find(p=>p.identifier===id);
        rule('sms_style').content='自定义文风';
        rule('sms_check_format').content='自定义检查';
        const original=structuredClone(ui.cfg);
        await ui.connectBranchOffline(rec);
        delete ui.ctx.saveFile;
        const chat=ui.ctx.chat;
        chat[0].mes=chat[0].mes.replace('真的来吗','手改过的原文');
        for (let n=1;n<=18;n++) {
            chat.push({mes:'主聊用户-'+n,is_user:true,send_date:10+n*2},
                {mes:n===18?'已经见面并公开身份':'相同的回复',send_date:11+n*2});
        }
        chat.push({mes:'隐藏楼层',is_system:true,send_date:50});
        const floors=chat.slice(0,-1);
        const before=structuredClone(chat);
        ui.loadThread();
        for (let n=1;n<=4;n++) {
            const text='回到短信-'+n;
            rec.messages.push({role:'user',text,ts:Date.now(),pending:true});
            ui.ctx.reply='<msg>新回答-'+n+'</msg>';
            await ui.generateModelReply([text]);
            const request=ui.requests[n]?.messages;
            assert.ok(request, 'missing request '+n);
            const rows=request.map(m=>m.content);
            const at=rows.findIndex(x=>x.includes('手改过的原文'));
            assert.ok(at>0);
            assert.ok(rows.indexOf('自定义文风')>=0 && rows.indexOf('自定义文风')<rows.indexOf('自定义检查'));
            assert.ok(rows.indexOf('自定义检查')<at);
            assert.deepEqual(request.slice(at,at+floors.length).map(m=>[m.role,m.content]),
                floors.map(m=>[m.is_user?'user':'assistant',m.extra?.pocket_phone_import
                    ? m.mes.replace(/\n\[Note: The following new dialogue takes place offline .*?\]$/,'') : m.mes]));
            assert.equal(request.at(-1).role,'user');
            assert.ok(rows.at(-1).includes(text));
            const all=rows.join('\n');
            for (const token of ['最初是匿名好友','周五见面','我到了','手改过的原文',text]) assert.equal(all.split(token).length,2,token);
            assert.doesNotMatch(all,/真的来吗|隐藏楼层|不能显示|单独解读|未发送|旧事/);
            const recent=request.slice(at+floors.length,-1).filter(m=>/回到短信-|新回答-/.test(m.content));
            assert.deepEqual(recent.map(m=>[m.role,m.content]),Array.from({length:n-1},(_,i)=>
                [['user','用户甲: 回到短信-'+(i+1)],['assistant','小季: 新回答-'+(i+1)]]).flat());
        }
        assert.deepEqual(ui.cfg,original);
        assert.deepEqual(chat,before);
        await ui.closePhone();
        assert.equal(chat.length,before.length+1);
        assert.match(chat.at(-1).mes,/回到短信-1[\s\S]*新回答-4/);
        assert.doesNotMatch(chat.at(-1).mes,/我到了|相同的回复/);
        const data=ui.phoneDataForTurn('再打开',rec.messages.length);
        assert.equal(data.phoneHistory,'');
    });
}

test('branch handoff checks the threshold and writes one summary plus the last 30 bubbles',async t=>{
    const {ui,rec}=offlineFixture(t);
    rec.messages.length=0;
    rec.segments=[];
    rounds(rec,1,18);
    rec.messages[1].recall='char';
    await ui.connectBranchOffline(rec);
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.doesNotMatch(ui.summarize.mock.calls[0].arguments[0],/第1次回复/);
    assert.equal(ui.ctx.chat.length,1);
    assert.match(ui.ctx.chat[0].mes,/本段摘要[\s\S]*来信第4轮[\s\S]*第18次回复/);
    assert.doesNotMatch(ui.ctx.chat[0].mes,/来信第3轮/);
    assert.equal(ui.ctx.chat[0].mes.match(/(?:小季|用户甲): /g).length,30);
    assert.equal(rec.messages.length,36);
    assert.equal(ui.phoneDataForTurn('开聊',36).phoneMemory,'');
});

test('RP after a saved phone floor reopens its window over a less recent independent branch',t=>{
    const ui=setup(t);
    const linked=ui.currentRecord();
    linked.messages.push({role:'char',text:'早先短信',ts:11});
    const other=ui.createNewThread(withGreeting(0));
    other.messages[0].ts=20;
    ui.ctx.chat.push({mes:'早先短信',extra:{pocket_phone_import:true,pocket_phone_thread:linked.id,pocket_phone_until:11}},
        {mes:'后续剧情',send_date:30});
    ui.openCharacterConversation();
    assert.equal(ui.currentRecord(),linked);
    other.messages[0].ts=40;
    ui.openCharacterConversation();
    assert.equal(ui.currentRecord(),other);
});

test('ordinary main chat returns after compression with its original phone floor only once',async t=>{
    const ui=setup(t);
    const rec=ui.currentRecord();
    rounds(rec,1,18);
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
    const floor=ui.ctx.chat[1];
    assert.equal(floor.extra.pocket_phone_import_mode,'memory');
    ui.ctx.chat.push({mes:'线下经历',send_date:42});
    ui.loadThread();
    rec.messages.push({role:'user',text:'新来信',pending:true,ts:60});
    await ui.generateModelReply(['新来信']);
    const rows=ui.requests.at(-1).messages.map(m=>m.content);
    assert.match(floor.mes,/The following new dialogue takes place offline/);
    const at=rows.indexOf(floor.mes.split('\n[Note: The following new dialogue takes place offline')[0]);
    assert.ok(at>0);
    assert.equal(rows[at+1],'线下经历');
    assert.equal(rows.join('\n').split('本段摘要').length,2);
    assert.equal(rows.join('\n').split('第18次回复').length,2);
    assert.match(rows.at(-1),/新来信/);
    assert.doesNotMatch(rows.join('\n'),/来信第1轮/);
});

test('missed call follow-up uses the SMS preset with one event and no call prompt or fake user',async t=>{
    const ui=setup(t);
    const rec=ui.createNewThread(Branches.scenes[0]);
    rec.messages.push({role:'char',callId:'call-missed',status:'missed',text:'[未接来电]',ts:20});
    ui.settings.calls={invite:'拨号专属',mode:'通话专属',ambient:'声音专属'};
    ui.ctx.reply='<沉默/>';
    await ui.followMissedCall('missed');
    assert.equal(ui.requests.length,1);
    assert.equal(rec.messages.length,1);
    const prompt=ui.requests[0].messages.map(m=>m.content).join('\n');
    assert.match(prompt,/无人接听/);
    assert.match(prompt,/通常 2 至 6 条/);
    assert.doesNotMatch(prompt,/拨号专属|通话专属|声音专属|只输出以下一种/);
    ui.ctx.reply='<心理话>晚点再说。</心理话><msg>我在楼下。</msg>';
    await ui.followMissedCall('rejected');
    assert.match(ui.requests.at(-1).messages.map(m=>m.content).join('\n'),/被拒接/);
    assert.equal(rec.messages.length,2);
    assert.equal(rec.messages[1].text,'我在楼下。');
    assert.equal(rec.messages[1].heart,'晚点再说。');
});
test('user-edited fields arrive intact at their respective request boundaries',async t=>{
    const ui=setup(t);
    const rec=ui.createNewThread(Branches.scenes[0]);
    const cfg=ui.settings.calls={invite:'来电邀请\n{拨号}',mode:'  接听及通话\n{接听}  ',ambient:'\n环境音示例',answer:'always'};
    ui.ctx.reply='<通话>在听。</通话>';
    await ui.requestCallTurn({kind:'dial',input:'[对方给你打来电话]',historyEnd:0},new AbortController().signal);
    const messages=ui.requests.at(-1).messages.map(m=>m.content);
    assert.ok(messages.includes(cfg.mode+'\n\n'+cfg.ambient));
    assert.ok(messages.some(m=>m.includes('[你刚接起对方的电话]')));
    assert.ok(!messages.includes(cfg.invite));
    rec.messages.push({role:'user',text:'好',ts:15,pending:true});
    ui.ctx.reply='<msg>来了。</msg>';
    await ui.generateModelReply(['好']);
    const sms=ui.requests.at(-1).messages.map(m=>m.content);
    assert.ok(sms.includes(cfg.invite));
    assert.ok(!sms.some(m=>m.includes(cfg.mode)||m.includes(cfg.ambient)));
});

const promptText = async ui => (await ui.build('本轮来信')).map(m=>m.content).join('\n');
for (const group of [false,true]) test('no gap before summary in long branches, including calls, group='+group,async t=>{
    const ui=setup(t,{smsHistoryCount:50},100000);
    const rec=ui.createNewThread({title:'支线',scene:'背景'});
    if (group) rec.group={members:[]};
    rounds(rec,1,75);
    if (!group) for (const m of rec.messages.slice(10,80)) m.callId='call-test';
    ui.ctx.getTokenCountAsync=async()=>500;
    await ui.compressBranch(rec,true);
    const rows=await ui.build('本轮来信');
    assert.equal(rec.segments.length,0);
    assert.equal(rows.filter(m=>/来信第\d+轮|第\d+次回复/.test(m.content)).length,150);
    assert.match(rows.at(-1).content,/本轮来信/);
    assert.equal(ui.settings.smsHistoryCount,50);
});

test('invalidated segments use raw text in SMS and handoff while deliberately muted ones remain hidden',async t=>{
    const {ui,rec}=offlineFixture(t);
    rounds(rec,1,40);
    await ui.compressBranch(rec,true);
    ui.deleteBubbleAt(5);
    assert.equal(rec.segments.at(-1).review,true);
    const before=await promptText(ui);
    assert.doesNotMatch(before,/本段摘要|来信第1轮|旧事|禁用记忆/);
    assert.match(before,/第1次回复[\s\S]*来信第40轮/);
    await ui.connectBranchOffline(rec);
    const floor=ui.ctx.chat[0].mes;
    assert.equal(floor.match(/来信第\d+轮|第\d+次回复/g).length,79);
    assert.doesNotMatch(floor,/本段摘要|来信第1轮|旧事|禁用记忆/);
});

test('same host shares regular RP but isolates private SMS, group SMS and world-book scan', async t=>{
    const ui=setup(t), main=ui.currentRecord();
    ui.ctx.getTokenCountAsync=async()=>10;
    ui.ctx.substituteParams=x=>x;
    ui.ctx.chatMetadata={timedWorldInfo:{sticky:{},cooldown:{}}};
    ui.ctx.worldSettings={world_info_depth:10};
    ui.world.getSortedEntries=async()=>[{uid:0,world:'book',key:['私信关键词'],position:0,order:100,hash:23,decorators:[],content:'世界书命中'}];
    const join=list=>list.map(m=>m.content).join('\n');
    assert.match(join(await ui.build('私信关键词')),/世界书命中/);
    main.messages.push({role:'user',ts:32,text:'私信关键词'});
    assert.match(await promptText(ui),/世界书命中/);
    await ui.prepareThreadChange();
    const g=ui.createNewThread({title:'群聊',scene:''});
    Object.assign(g,{group:{members:[]},kind:'linked',mainChatId:main.mainChatId});
    ui.switchToThread(g);
    assert.doesNotMatch(await promptText(ui),/私信关键词|世界书命中/);
    g.messages.push({role:'char',speaker:'阿明',text:'只在群内',ts:45});
    await ui.prepareThreadChange();
    ui.ctx.chat.push({mes:'共同经历',send_date:46});
    ui.switchToThread(main);
    const text=await promptText(ui);
    assert.match(text,/私信关键词[\s\S]*共同经历/);
    assert.doesNotMatch(text,/只在群内/);
});

test('pending before exit is in the prior floor once, separate from the new user input',async t=>{
    const ui=setup(t),rec=ui.currentRecord();
    rec.messages.push({role:'user',text:'此前未回复',pending:true,ts:20});
    await ui.closePhone();
    ui.visit();
    ui.ctx.chat.push({mes:'后续剧情',send_date:30});
    rec.messages.push({role:'user',text:'最新来信',pending:true,ts:40});
    await ui.generateModelReply(ui.collectPendingUserTexts());
    const rows=ui.requests.at(-1).messages;
    assert.equal(rows.map(m=>m.content).join('\n').split('此前未回复').length,2);
    assert.match(rows.at(-1).content,/最新来信/);
    assert.doesNotMatch(rows.at(-1).content,/此前未回复/);
});

test('hand-edited host summary and transfer pin are each used once and never overwrite the phone cache',async t=>{
    const {ui,rec}=offlineFixture(t);
    await ui.connectBranchOffline(rec,true);
    ui.ctx.chat[0].mes=ui.ctx.chat[0].mes.replace('周五见面','周六见面');
    const before=structuredClone(ui.ctx.chat);
    const text=await promptText(ui);
    assert.equal(text.split('本机置顶内容').length,2);
    assert.match(text,/周六见面/);
    assert.doesNotMatch(text,/周五见面/);
    assert.equal(ui.getPhoneMemorySummary(),'周五见面');
    assert.deepEqual(ui.ctx.chat,before);
    ui.ctx.chat.length=0;
    assert.doesNotMatch(await promptText(ui),/周五见面|我到了|真的来吗/);
});

test('revising a delivered answer changes phone context across reload while leaving the main floor intact',async t=>{
    const ui=setup(t), rec=ui.currentRecord();
    rec.messages.push({role:'user',text:'旧提问',ts:30},{role:'char',text:'旧答案',ts:31,replyGroupId:'a'});
    await ui.closePhone();
    ui.visit();
    ui.ctx.chat.push({mes:'后续现场',send_date:40});
    const saved=structuredClone(ui.ctx.chat);
    ui.ctx.reply='<msg>新答案</msg>';
    await ui.rerollBubbleAt(1);
    assert.doesNotMatch(JSON.stringify(ui.requests.at(-1).messages),/旧答案|后续现场/);
    assert.match(await promptText(ui),/旧提问[\s\S]*新答案[\s\S]*后续现场/);
    await ui.closePhone();
    assert.deepEqual(ui.ctx.chat,saved);
    const reopened=setup(t,structuredClone(ui.settings));
    reopened.ctx.chat=saved;
    assert.doesNotMatch(await promptText(reopened),/旧答案/);
    reopened.deleteBubbleAt(1);
    assert.doesNotMatch(await promptText(reopened),/旧答案|新答案/);
    assert.match(saved[1].mes,/旧答案/);
});

test('a failed batch survives a settings reload and can be retried even with no new bubbles',async t=>{
    const ui=setup(t),rec=ui.currentRecord();
    rounds(rec,1,30);
    ui.summarize.mock.mockImplementationOnce(async()=>{throw Error('offline')});
    await ui.closePhone();
    const reopened=setup(t,structuredClone(ui.settings));
    assert.equal(reopened.phoneBatch().messages.length,60);
    assert.equal((await reopened.manual()).mode,'memory');
    assert.equal(reopened.phoneBatch().messages.length,0);
    assert.equal((await reopened.manual()).skipped,true);
    assert.equal(reopened.ctx.chat.length,2);
    assert.match(await promptText(reopened),/本段摘要[\s\S]*来信第16轮[\s\S]*第30次回复/);
});

test('a resolved host save is checked against server data and retries the same floor',async t=>{
    const ui=setup(t),rec=ui.currentRecord();
    ui.ctx.getRequestHeaders=()=>({});
    rec.messages.push({role:'user',text:'第一批',ts:25});
    ui.ctx.readBack=[];
    assert.equal((await ui.manual()).ok,false);
    assert.equal(ui.getPhoneImportState().lastMsgTs,0);
    assert.equal(ui.phoneBatch().messages.length,1);
    ui.ctx.readBack=undefined;
    rec.messages.push({role:'user',text:'第二批',ts:25});
    await ui.manual();
    assert.equal(ui.ctx.chat.length,3);
    assert.match(ui.ctx.chat[1].mes,/第一批/);
    assert.doesNotMatch(ui.ctx.chat[2].mes,/第一批/);
    assert.match(ui.ctx.chat[2].mes,/第二批/);
    assert.equal(ui.phoneBatch().messages.length,0);
});

test('branch and linked budget trimming protects current input, summaries and stored raw rows',async t=>{
    const ui=setup(t);
    rounds(ui.currentRecord(),1,20);
    await ui.closePhone();
    ui.ctx.chat.push({mes:'最新进展',send_date:22});
    ui.ctx.getTokenCountAsync=async text=>text.includes('来信第6轮')?99999999:1;
    const text=await promptText(ui);
    assert.match(text,/本段摘要[\s\S]*最新进展[\s\S]*本轮来信/);
    assert.doesNotMatch(text,/来信第6轮/);
    assert.match(ui.ctx.chat[1].mes,/来信第6轮/);
    const branch=ui.createNewThread({title:'独立',scene:'旧友'});
    rounds(branch,1,20);
    const trimmed=await promptText(ui);
    assert.doesNotMatch(trimmed,/来信第6轮/);
    assert.match(trimmed,/第20次回复[\s\S]*本轮来信/);
    assert.equal(branch.messages.length,40);
    ui.ctx.getTokenCountAsync=async()=>99999999;
    await assert.rejects(ui.build('本轮来信'),/上下文不足/);
});

test('a new batch does not publish or hide unconfirmed legacy text from an older visit',async t=>{
    const ui=setup(t), rec=ui.currentRecord();
    rec.messages.push({role:'user',text:'升级前的消息',ts:22});
    ui.visit();
    rec.messages.push({role:'char',text:'新消息',ts:23});
    await ui.closePhone();
    assert.doesNotMatch(ui.ctx.chat.at(-1).mes,/升级前的消息/);
    assert.match(await promptText(ui),/升级前的消息[\s\S]*新消息/);
});

test('old summary remains in its floor, subsequent compression cannot reintroduce an obsolete detail',async t=>{
    const ui=setup(t), rec=ui.currentRecord();
    rounds(rec,1,17);
    ui.summarize.mock.mockImplementationOnce(async()=>'首次约定周五');
    await ui.closePhone();
    ui.ctx.chat.at(-1).mes=ui.ctx.chat.at(-1).mes.replace('首次约定周五','已改成周六');
    ui.visit();
    rounds(rec,18,36);
    await ui.closePhone();
    assert.doesNotMatch(ui.summarize.mock.calls[1].arguments[0],/首次约定周五/);
    assert.doesNotMatch(await promptText(ui),/首次约定周五/);
    assert.match(await promptText(ui),/已改成周六[\s\S]*本段摘要/);
});

test('a long 30-bubble tail does not cause a new summary for every incoming bubble',async t=>{
    const ui=setup(t),rec=ui.createNewThread({title:'支线'});
    rounds(rec,1,16);
    ui.ctx.getTokenCountAsync=async text=>text.length>200?11000:100;
    await ui.compressBranch(rec,true);
    assert.equal(ui.summarize.mock.callCount(),1);
    rounds(rec,17,17);
    await ui.compressBranch(rec,true);
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.match(await promptText(ui),/来信第2轮/);
    await ui.compressBranch(rec,true,true);
    assert.equal(ui.summarize.mock.callCount(),2);
});

test('deleting one bubble from a saved summary restores the rest of the batch on the phone only',async t=>{
    const ui=setup(t),rec=ui.currentRecord();
    rounds(rec,1,18);
    await ui.closePhone();
    const saved=structuredClone(ui.ctx.chat);
    ui.visit();
    ui.deleteBubbleAt(0);
    const prompt=await promptText(ui);
    assert.doesNotMatch(prompt,/来信第1轮|本段摘要/);
    assert.equal(prompt.match(/来信第\d+轮|第\d+次回复/g).length,35);
    assert.deepEqual(ui.ctx.chat,saved);
});

for(const order of [100000,100001]) for(const transport of ['st','custom']) {
    test('linked group opening, actual transport preview and reroll '+order+' '+transport,async t=>{
        const ui=setup(t,{realTimeAwareness:true},order);
        const rec=ui.currentRecord();
        ui.settings.apiMode=transport;
        ui.settings.characterOverrides[key]={groupProfiles:[{name:'甲',id:'actor',language:'ja'},{name:'乙',language:'en'}]};
        rec.group={members:[{name:'甲',aliases:['阿甲'],manual:true},{name:'乙',aliases:[],manual:true}],locked:true,language:'简体中文'};
        rec.scene='下班以后\n【仅角色先发时】问候{{user}}';
        rec.connected=true;
        ui.ctx.chat.push({mes:'其他窗口写回',extra:{pocket_phone_import:true,pocket_phone_thread:'other'}});
        ui.ctx.reply='阿甲：<msg>お疲れ</msg><i18n>辛苦了</i18n>';
        const original=structuredClone(ui.cfg);
        await ui.generateModelReply([],{branchOpening:true});
        assert.equal(ui.requests.length,1);
        assert.equal(rec.messages.length,1);
        assert.equal(rec.messages[0].speakerId,'actor');
        assert.equal(rec.messages[0].text,'お疲れ<i18n>辛苦了</i18n>');
        const request=ui.requests[0].messages, sent=request.map(x=>x.content).join('\n');
        assert.match(sent,/主聊短信/);
        assert.match(sent,/下班以后/);
        assert.match(sent,/甲（日语）、乙（英语）/);
        assert.match(request.at(-1).content,/群聊主动开场.*\n问候用户甲/);
        assert.doesNotMatch(sent,/其他窗口写回|本轮发出的短信|<UserInput>|正在手机上私聊/);
        const snapshot=TurnPreview.latest(rec.messages);
        assert.equal(snapshot.raw,ui.ctx.reply);
        assert.equal(snapshot.state,'已完成');
        assert.deepEqual(snapshot.messages.map(({role,content})=>({role,content})),request);
        assert.ok(snapshot.checks.find(c=>c.title==='群聊翻译').ok);
        assert.doesNotMatch(JSON.stringify(ui.settings),/阿甲：<msg>お疲れ/);
        await ui.generateModelReply([],{branchOpening:true});
        assert.equal(ui.requests.length,1);
        ui.ctx.reply='乙：<msg>Hey<i18n>嗨</i18n></msg>';
        await ui.rerollBubbleAt(0);
        assert.equal(ui.requests.length,2);
        assert.equal(TurnPreview.latest(rec.messages).raw,ui.ctx.reply);
        assert.equal(rec.messages.length,1);
        assert.equal(rec.messages[0].speaker,'乙');
        assert.deepEqual(ui.cfg,original);
        const other=ui.createNewThread({title:'另一个窗口',scene:'其他'});
        assert.equal(TurnPreview.latest(other.messages),undefined);
        ui.switchToThread(rec);
        assert.equal(TurnPreview.latest(rec.messages).raw,ui.ctx.reply);
    });
}

test('older private-only presets gain group rules only in the request, removed slots stay removed',async t=>{
    const ui=setup(t);
    const rec=ui.currentRecord();
    rec.group={members:[{name:'甲',aliases:[],manual:true,language:'ja'}],language:'en'};
    for(const v of ['v1','v1.1','v1.2']){
        const original=JSON.parse(readFileSync(new URL('../预设/口袋小手机预设-'+v+'.json',import.meta.url)));
        if(v==='v1.2') for(const g of original.prompt_order)g.order=g.order.filter(r=>r.identifier!=='pp_group_translation');
        const record=ui.settings.phonePresets[ui.settings.phonePresetName];
        record.settings=structuredClone(original);
        const txt=(await ui.build('@甲 在吗')).map(r=>r.content).join('\n');
        assert.match(txt,/群聊格式/);
        assert.match(txt,/甲 · 日语/);
        if(v==='v1.2')assert.doesNotMatch(txt,/【群聊翻译】/);
        else assert.match(txt,/【群聊翻译】/);
        assert.deepEqual(record.settings,original);
    }
});

test('private raw reply remains separate from the decoded SMS and failed group replies can be inspected',async t=>{
    const ui=setup(t);
    const rec=ui.currentRecord();
    rec.messages.push({role:'user',text:'早',pending:true});
    ui.ctx.reply='  <msg>Good morning<i18n>早上好</i18n></msg>\n';
    await ui.generateModelReply(['早']);
    assert.equal(TurnPreview.latest(rec.messages).raw,ui.ctx.reply);
    assert.equal(rec.messages.at(-1).text,'Good morning<i18n>早上好</i18n>');
    const room=ui.createNewThread({title:'锁定',scene:''});
    room.group={members:[{name:'甲',aliases:[]}],locked:true};
    ui.ctx.reply='乙：<msg>未加入</msg>';
    await ui.generateModelReply([],{branchOpening:true});
    const trace=TurnPreview.latest(room.messages);
    assert.equal(trace.raw,ui.ctx.reply);
    assert.equal(trace.state,'未完成');
    assert.equal(room.messages.at(-1).replyFailed,true);
    assert.notEqual(TurnPreview.latest(rec.messages).raw,trace.raw);
});

test('moving an incorrect speaker to an existing profile retains the destination photo and language', t => {
    const ui = setup(t), rec = ui.currentRecord();
    const m = {name:'林川',profileId:'one',aliases:[],language:'fr',manual:true};
    rec.group = {members:[m]};
    rec.messages.push({role:'char',speaker:m.name,speakerId:'one',text:'早',ts:20});
    const src = {name:'林川',id:'one',language:'ja',avatarDataUrl:Symbol('one')};
    const dest = {name:'阿洛',id:'two',language:'en',avatarDataUrl:Symbol('two')};
    const expected = {...dest};
    ui.settings.characterOverrides[key] = {groupProfiles:[src,dest]};
    const get = ui.doc.getElementById;
    const langs = [src.language,'fr'].map(value => ({querySelector:()=>({value})}));
    const fields = {
        'pp-person-name':{value:'阿洛'},'pp-person-alias':{value:''},'pp-person-picture':{},
        'pp-clear-picture':{},'pp-person-file':{},
        'pp-modal-body':{querySelectorAll:s=>s==='.pp-group-lang'?langs:[],querySelector:()=>({querySelectorAll:()=>[]})},
    };
    ui.doc.getElementById = id => fields[id] || get(id);
    ui.editMember(rec,m);
    assert.match(ui.doc.dialog.bodyHtml,/pp-person-dm/);
    ui.doc.dialog.onOk();
    assert.deepEqual(dest,expected);
    assert.equal(m.profileId,'two');
    assert.equal(rec.messages[0].speakerId,'two');
    assert.equal(rec.messages[0].speaker,'阿洛');
    assert.equal(m.language,'');
    assert.deepEqual(m.aliases,['林川']);
});

test('turn preview copies only message text and masks credentials and binary attachments', () => {
    const thread = [];
    const msg = {role:'user', content:[{type:'text',text:'去看电影 Bearer example-secret'},
        {type:'image_url',image_url:{url:'omitted-binary'}}], headers:{private:'private-headers'}};
    const trace = TurnPreview.start(thread,{audit:{},smsTail:[]},[msg],'林川');
    trace.sent([msg]);
    trace.append('Bearer '); trace.append('example-secret\n<msg>好</msg>'); trace.finish('已完成');
    const snapshot = TurnPreview.latest(thread);
    assert.doesNotMatch(JSON.stringify(snapshot),/example-secret|omitted-binary|private-headers/);
    assert.match(TurnPreview.promptText(snapshot),/去看电影.*已隐藏凭据.*\n.*已省略附件/);
    assert.match(snapshot.raw,/<msg>好<\/msg>/);
    assert.equal(JSON.stringify(thread),'[]');
});

test('preview distinguishes missing scanner, empty book list, scanned with no matches and hits', async t => {
    const ui=setup(t);
    const rec=ui.currentRecord();
    ui.ctx.getTokenCountAsync=async()=>10;
    ui.ctx.worldSettings={world_info_depth:10};
    ui.ctx.chatMetadata={timedWorldInfo:{sticky:{},cooldown:{}}};
    const send = async text => {
        rec.messages.push({role:'user',text,pending:true,ts:Date.now()});
        await ui.generateModelReply([text]);
        const trace=TurnPreview.latest(rec.messages);
        return Object.fromEntries(trace.checks.map(r=>[r.title,r.value]));
    };
    const off=await send('早上好');
    assert.equal(off['角色性格'],'预设已关闭');
    assert.equal(off['世界书扫描'],'未扫描');
    ui.world.getSortedEntries=async()=>[];
    ui.cfg.prompt_order.find(g=>g.character_id===100001).order.find(r=>r.identifier==='charPersonality').enabled=true;
    const empty=await send('中午好');
    assert.equal(empty['世界书扫描'],'无可扫描条目');
    assert.equal(empty['角色性格'],'角色卡未填写');
    ui.world.getSortedEntries=async()=>[{uid:1,world:'test',key:['汽水'],position:0,order:100,hash:23,decorators:[],content:'气泡饮料'}];
    assert.equal((await send('晚上好'))['世界书扫描'],'未命中');
    assert.equal((await send('喝汽水吗'))['世界书扫描'],'命中 1 条');
    assert.match(TurnPreview.promptText(TurnPreview.latest(rec.messages)),/气泡饮料/);
});

function sharedChatFixture(t,order=100001) {
    const ui=setup(t,{},order);
    const target=ui.currentRecord();
    const persona=ui.sharedPersona();
    Object.assign(target,{readGroup:true,sharePersona:persona,contactId:'Lin'});
    const source={id:'g',title:'出游群',shareGroup:'grant',sharePersona:persona,mainChatId:'main-a',
        messages:[],group:{locked:true,members:[{name:'林川',profileId:'Lin'},{name:'小满',profileId:'X'}]}};
    ui.settings.threadStore[key].threads.push(source);
    function send(text,props={}) {
        const m={role:'char',speaker:'林川',speakerId:'Lin',text,ts:source.messages.length+1,...props};
        ui.stampSharedExperience(source,m);
        source.messages.push(m);
        return m;
    }
    const read=()=>ui.sharedGroupMemory(target,target.messages.length).join('\n');
    return {ui,source,target,send,read};
}

test('group sharing requires two opt-ins, current identity, host, and speaker IDs present at delivery',t=>{
    const {ui,target,source,send,read}=sharedChatFixture(t);
    source.shareGroup='';
    send('开启前');
    source.shareGroup='starts-now';
    send('缺席时的暗号');
    source.group.members.push({name:'小北',profileId:'North'});
    send('小北也知道的消息');
    target.contactId='North';
    assert.match(read(),/小北也知道的消息/);
    assert.doesNotMatch(read(),/开启前|缺席时的暗号/);
    source.group.members.pop();
    send('离场后的通知');
    assert.doesNotMatch(read(),/离场后/);
    target.contactId='different-id';
    assert.equal(read(),'');
    target.contactId='Lin';
    assert.match(read(),/缺席时的暗号/);
    assert.doesNotMatch(read(),/开启前/);
    target.readGroup=false;
    assert.equal(read(),'');
    target.readGroup=true;
    ui.ctx.name1='另一个身份';
    assert.equal(read(),'');
    ui.ctx.name1='用户甲';
    source.mainChatId='other';
    assert.equal(read(),'');
    source.mainChatId='main-a';
    source.shareGroup='new-grant';
    assert.equal(read(),'');
    send('重开后');
    assert.match(read(),/重开后/);
    assert.doesNotMatch(read(),/缺席时的暗号/);
    target.messages.push({role:'char',text:'回放',ts:3});
    assert.deepEqual(ui.sharedGroupMemory(target,0),[]);
});

test('group sharing respects visible edited copies, repeated lines, removed floors, summaries and deliberate silence',t=>{
    const {ui,source,target,send,read}=sharedChatFixture(t);
    send('南门',{ppFloor:'batch'});
    send('南门',{ppFloor:'batch'});
    const row={extra:{pocket_phone_import:true,pocket_phone_batch:'batch',pocket_phone_thread:source.id,
        pocket_phone_import_mode:'raw'},mes:'<phone>\n林川: 北门\n林川: 南门\n</phone>'};
    ui.ctx.chat.push(row);
    assert.match(read(),/北门[\s\S]*南门/);
    assert.equal(read().match(/南门/g).length,1);
    row.is_system=true;
    assert.equal(read(),'');
    ui.ctx.chat.pop();
    assert.equal(read(),'');
    source.memoryParts=[{id:'one',text:'只用这份群聊摘要',count:1,version:Branches.Archive.version('林川: 被压缩的那一句')}];
    const m=send('被压缩的那一句',{ppPart:'one'});
    assert.match(read(),/只用这份群聊摘要/);
    assert.doesNotMatch(read(),/被压缩|北门|南门/);
    source.memoryParts[0].enabled=false;
    assert.equal(read(),'');
    source.memoryParts[0].review=true;
    assert.match(read(),/被压缩/);
    m.recall='char';
    assert.equal(read(),'');
    send('用户撤回',{role:'user',recall:'seen'});
    assert.equal(read(),'');
    send('公开群消息');
    ui.settings.smsHistoryCount=0;
    assert.equal(read(),'');
    ui.settings.smsHistoryCount='all';
    target.group={locked:true,members:[{name:'同名',profileId:'Lin'},{name:'新人',profileId:'new'}]};
    assert.equal(read(),'');
    target.group.members.pop();
    assert.match(read(),/公开群消息/);
    target.group.locked=false;
    assert.equal(read(),'');
    target.group.locked=true;
    for (const prop of ['spectator','direct']) {
        source[prop]=true;
        assert.equal(read(),'');
        delete source[prop];
    }
    source.kind='branch';
    assert.equal(read(),'');
    delete source.kind;
    target.kind='branch';
    assert.equal(read(),'');
});

for (const order of [100000,100001]) test('group excerpts use only the memory slot when room is left, order '+order,async t=>{
    const {ui,send,target}=sharedChatFixture(t,order);
    send('群里刚刚确认周日四点',{thinking:'思考区内容',heart:'心声内容'});
    const home=ui.phoneDataForTurn('定了吗',0);
    assert.doesNotMatch([home.phoneMemory,home.phoneHistory,...home.scanHistory.map(r=>r.text)].join('\n'),/刚刚确认/);
    assert.match(home.sharedMemory.join(''),/刚刚确认/);
    ui.ctx.getTokenCountAsync=async text=>text.length;
    ui.cfg.openai_max_context=120000;
    const prompt=async()=> (await ui.build('本次提问')).map(m=>m.content).join('\n');
    const body=await prompt();
    assert.equal(body.split('群里刚刚确认周日四点').length,2);
    assert.doesNotMatch(body,/思考区内容|心声内容/);
    assert.equal(ui.getPhoneMemorySummary(),'');
    assert.equal(target.messages.length,0);
    assert.equal(ui.phoneBatch().messages.length,0);
    ui.ctx.getTokenCountAsync=async text=>text.includes('刚刚确认') ? 999999 : 1;
    const reduced=await prompt();
    assert.doesNotMatch(reduced,/刚刚确认/);
    assert.match(reduced,/本次提问/);
    ui.ctx.getTokenCountAsync=async()=>1;
    ui.cfg.prompt_order.find(g=>g.character_id===order).order.find(p=>p.identifier==='sms_summary').enabled=false;
    assert.doesNotMatch(await prompt(),/刚刚确认/);
});

test('group sharing validates the entire saved summary and falls back to edited visible lines',t=>{
    const {ui,source,target,send,read}=sharedChatFixture(t);
    const rows=['群里提议周六','改约周日'].map((text,i)=>{
        const id='batch-'+i;
        send(text,{ppPart:'earlier',ppFloor:id});
        return {mes:'<phone>\n林川: '+text+'\n</phone>', extra:{pocket_phone_import:true,
            pocket_phone_thread:source.id,pocket_phone_import_mode:'raw',pocket_phone_batch:id}};
    });
    ui.ctx.chat.push(...rows);
    source.memoryParts=[{id:'earlier',text:'时间已定，周日出发',count:2,floors:['batch-0','batch-1'],
        version:Branches.Archive.version(rows.map(r=>r.mes).join('\n'))}];
    assert.match(read(),/时间已定/);
    assert.doesNotMatch(read(),/周六|改约周日/);
    rows[1].mes=rows[1].mes.replace('改约周日','后来取消了');
    assert.match(read(),/后来取消了/);
    assert.doesNotMatch(read(),/时间已定|改约周日/);
    rows[1].is_system=true;
    assert.doesNotMatch(read(),/后来取消了|时间已定|改约周日/);
    const data=ui.phoneDataForTurn('何时',target.messages.length);
    assert.doesNotMatch(data.phoneMemory,/周六|改约周日/);
});

test('a grant revoked during prompt assembly cancels the shared turn before transport',async t=>{
    const {ui,source,send,target}=sharedChatFixture(t);
    send('保密内容');
    ui.ctx.getTokenCountAsync=async text=>{
        if(text.includes('保密内容')) delete source.shareGroup;
        return 1;
    };
    target.messages.push({role:'user',text:'说了吗',ts:20,pending:true});
    await ui.generateModelReply(['说了吗']);
    assert.equal(ui.requests.length,0);
    assert.equal(target.messages[0].pending,true);
    assert.doesNotMatch(JSON.stringify(target),/保密内容/);
});
function memberDialog(names) {
    return {locked:true,translate:false,members:names.map((name,i)=>({name,aliases:[],manual:true,profileId:'peer-'+i,language:'ja'}))};
}

for (const order of [100000,100001]) {
    test('member direct chat uses the selected person, private protocol, language and calls '+order, async t=>{
        const ui=setup(t,{},order);
        const rec=ui.currentRecord();
        Object.assign(rec,{title:'私聊名',direct:true,group:memberDialog(['小林']),scene:'秘密基地'});
        const original=structuredClone(ui.cfg);
        rec.messages.push({role:'user',text:'早呀',pending:true,ts:10});
        ui.ctx.reply='<msg>おはよう<i18n>早上好</i18n></msg>';
        await ui.generateModelReply(['早呀']);
        const prompt=ui.requests[0].messages.map(m=>m.content).join('\n');
        assert.match(prompt,/当前只扮演"小林"/);
        assert.match(prompt,/秘密基地/);
        assert.match(prompt,/日本語/);
        assert.doesNotMatch(prompt,/【群聊翻译】|姓名：<msg>/);
        assert.equal(rec.messages.at(-1).speaker,'小林');
        assert.equal(rec.messages.at(-1).speakerId,'peer-0');
        assert.equal(rec.messages.at(-1).text,'おはよう');
        assert.equal(ui.callContact({name:'小季',key}).name,'小林');
        ui.ctx.reply='<通话>到家啦</通话>';
        const result=await ui.requestCallTurn({kind:'talk',input:'到了吗',historyEnd:2},new AbortController().signal);
        assert.equal(result.text,'到家啦');
        assert.match(JSON.stringify(ui.requests.at(-1)),/小林/);
        assert.deepEqual(ui.cfg,original);
    });
}

test('observer can continue, reroll and import but cannot type, call, pay or impersonate another role',async t=>{
    const ui=setup(t);
    const rec=ui.currentRecord();
    Object.assign(rec,{title:'旁观',spectator:true,group:memberDialog(['小林','小树'])});
    ui.visit();
    const wallet=structuredClone(ui.settings.wallet);
    ui.queueUserMessage({text:'冒充玩家'});
    ui.openPayForm('transfer');
    assert.deepEqual(ui.settings.wallet,wallet);
    await ui.generateModelReply(['不应发送']);
    await assert.rejects(ui.requestCallTurn({kind:'talk',input:'测试'},new AbortController().signal),/旁观/);
    assert.equal(ui.requests.length,0);
    assert.equal(rec.messages.length,0);
    ui.ctx.reply='小林：<转账>10 车费</转账>\n小杰：<msg>不在名单里</msg>\n小树：<msg>你来啦</msg>';
    await ui.generateModelReply([],{observe:true});
    assert.equal(rec.messages.length,1);
    assert.equal(rec.messages[0].speaker,'小树');
    assert.equal(rec.messages[0].text,'你来啦');
    assert.equal(rec.messages[0].payment,undefined);
    assert.match(JSON.stringify(ui.requests.at(-1)),/旁观模式/);
    assert.equal(ui.requests.at(-1).messages.at(-1).role,'user');
    assert.doesNotMatch(ui.requests.at(-1).messages.map(m=>m.content).join(''),/<UserInput>\s*<\/UserInput>/);
    ui.ctx.reply='小林：<msg>好久不见</msg>';
    await ui.rerollBubbleAt(0);
    assert.equal(rec.messages.length,1);
    assert.equal(rec.messages[0].text,'好久不见');
    assert.equal((await ui.manual()).ok,true);
    assert.equal(ui.ctx.saveChat.mock.callCount(),1);
    assert.match(ui.ctx.chat.at(-1).mes,/【线上互聊 · 小林、小树】.*玩家未参与[\s\S]*小林: 好久不见/);
    assert.doesNotMatch(ui.ctx.chat.at(-1).mes,/你来啦|冒充玩家|用户甲|不在名单里/);
    assert.equal((await ui.manual()).skipped,true);
    const loaded=Branches.importThread(Branches.exportThread(rec,'角色卡'),'copy');
    assert.equal(loaded.spectator,true);
    assert.equal(loaded.kind,'branch');
    assert.equal(loaded.group.locked,true);
    const prev=ui.doc.getElementById;
    const nodes={'pp-person-name':{value:'小林'},'pp-merge':{value:'小树'},'pp-person-alias':{value:''},'pp-person-picture':{},'pp-clear-picture':{},'pp-person-file':{},'pp-modal-body':{querySelectorAll:()=>[]}};
    ui.doc.getElementById = id=>nodes[id] || prev(id);
    ui.editMember(rec,rec.group.members[0]);
    assert.equal(ui.doc.dialog.onOk(),false);
    assert.equal(rec.group.members.length,2);
    loaded.group.members.pop();
    assert.throws(()=>Branches.exportThread(loaded,'角色卡'),/invalid observer/);
});

test('direct chats never resolve to a one-person group or another host, and portable roles cannot overlap',t=>{
    const ui=setup(t);
    const main=ui.currentRecord();
    const rooms=ui.settings.threadStore[key].threads;
    const ordinary={id:'only',mainChatId:'main-a',title:'一人群',messages:[],group:memberDialog(['小林'])};
    rooms.push(ordinary,{...ordinary,id:'other',direct:true,mainChatId:'main-b'});
    assert.equal(ui.findContactRoom(key,'main-a','peer-0'),undefined);
    assert.equal(ui.usesGroupRules(ordinary),true);
    main.contactId='peer-0';
    assert.equal(ui.findContactRoom(key,'main-a','peer-0'),main);
    const dm={...ordinary,direct:true,unreadCount:2};
    assert.equal(ui.roomUnread(dm),2);
    assert.equal(ui.usesGroupRules(dm),false);
    const file=Branches.exportThread(dm,'角色卡');
    const copy=Branches.importThread(file,'copy');
    assert.equal(copy.direct,true);
    assert.equal(ui.roomUnread(copy),0);
    file.thread.spectator=true;
    assert.throws(()=>Branches.importThread(file,'bad'),/invalid direct/);
});

function archiveFixture(t) {
    const ui=setup(t), rec=ui.currentRecord();
    ui.ctx.chat.length=0;
    ui.visit();
    const add=(n,local=false)=>{
        for(let i=0;i<n;i++) {
            const id=rec.messages.length+1;
            rec.messages.push({role:id%2?'user':'char',text:'《短信'+id+'》',ts:id,...(local?{ppLocal:true}:{ppQueued:true})});
        }
    };
    const read=(end=rec.messages.length)=>{
        const d=ui.phoneDataForTurn('然后呢',end);
        return [d.phoneMemory,...d.mainHistory.map(m=>m.mes),...d.smsBefore.values(),d.phoneHistory].join('\n');
    };
    return {ui,rec,add,read};
}

test('archive · exactly six already summarized, tail of thirty, hand edits and hidden host row', async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(36);
    await ui.buildArchive(rec,'part');
    assert.equal(rec.memoryParts[0].count,6);
    assert.equal(ui.phoneBatch().messages.length,36);
    assert.equal(ui.phoneBatch().reuse.count,6);
    assert.equal((read().match(/本段摘要/g)||[]).length,1);
    assert.doesNotMatch(read(),/《短信6》/);
    assert.equal((read().match(/《短信/g)||[]).length,30);
    assert.equal((await ui.manual()).ok,true);
    assert.equal(ui.summarize.mock.callCount(),1);
    const row=ui.ctx.chat[0];
    assert.equal(row.mes.match(/《短信/g).length,30);
    assert.match(row.mes,/本段摘要[\s\S]*《短信7》/);
    assert.equal(read().match(/本段摘要/g).length,1);
    row.mes=row.mes.replace('《短信36》','改后的最后一句');
    assert.match(read(),/改后的最后一句/);
    assert.doesNotMatch(read(),/《短信36》/);
    row.is_system=true;
    assert.doesNotMatch(read(),/本段摘要|《短信|改后的最后一句/);
    await ui.manual();
    assert.equal(ui.ctx.chat.length,1);
});
test('archive · 100 visits of 12, complete raw floors folded only on phone, changes reopen sources',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    ui.ctx.getTokenCountAsync=async text=>text.length;
    for(let i=0;i<100;i++){
        ui.visit();
        add(12);
        await ui.manual();
        if(i===14) ui.ctx.chat.push({mes:'线下买票',send_date:200});
    }
    const before=structuredClone(ui.ctx.chat);
    assert.equal(ui.summarize.mock.callCount(),0);
    await ui.buildArchive(rec,'part');
    assert.equal(rec.memoryParts[0].floors.length,97);
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.doesNotMatch(ui.summarize.mock.calls[0].arguments[0],/线下买票|《短信1165》/);
    assert.equal((read().match(/《短信/g)||[]).length,36);
    assert.equal((read().match(/本段摘要/g)||[]).length,1);
    assert.match(read(),/线下买票/);
    assert.deepEqual(ui.ctx.chat,before);
    assert.equal(ui.phoneBatch().messages.length,0);
    assert.equal(rec.messages.length,1200);
    const reopen=setup(t,structuredClone(ui.settings));
    reopen.ctx.chat=structuredClone(ui.ctx.chat);
    const actual=reopen.phoneDataForTurn('再问',1200).mainHistory.map(r=>r.mes).join('\n');
    assert.equal(actual.match(/《短信/g).length,36);
    ui.ctx.chat[0].mes=ui.ctx.chat[0].mes.replace('《短信1》','修改过的开头');
    assert.match(read(),/修改过的开头/);
    assert.doesNotMatch(read(),/本段摘要|《短信1》/);
    ui.ctx.chat[1].is_system=true;
    assert.doesNotMatch(read(),/《短信13》/);
    assert.match(read(),/《短信25》/);
});
test('archive · local-only segment never written when sync resumes, new private arrival stays local',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(80,true);
    await ui.buildArchive(rec,'part');
    assert.equal(rec.memoryParts[0].count,50);
    assert.match(read(),/本段摘要/);
    assert.doesNotMatch(read(),/《短信1》/);
    add(6);
    rec.messages.push({role:'char',text:'自动来信',ts:90,ppLocal:true,socialOrigin:'test'});
    await ui.manual();
    assert.doesNotMatch(ui.ctx.chat[0].mes,/本段摘要|《短信80》|自动来信/);
    assert.equal(ui.ctx.chat[0].mes.match(/《短信/g).length,6);
    assert.equal(read().match(/《短信81》/g).length,1);
    rec.messages.at(-1).socialReview=true;
    assert.doesNotMatch(read(),/自动来信/);
});
test('archive · stage is reversible and never exposed when its member is muted, edited or in the future',async t=>{
    const ui=setup(t), rec=ui.createNewThread({title:'测试支线'});
    rec.segments=Array.from({length:6},(_,i)=>({id:'s'+i,text:'片段'+i}));
    for(const s of rec.segments) rec.messages.push({text:s.text,role:'char',archivedIn:s.id});
    await ui.buildArchive(rec,'stage');
    assert.equal(rec.memoryVolumes[0].ids.length,4);
    assert.equal(Branches.memoryText(rec),'本段摘要\n\n片段4\n\n片段5');
    assert.equal(Branches.memoryText(rec,2),'片段0\n\n片段1');
    assert.equal(ui.stageFor(rec),undefined);
    rec.segments[0].enabled=false;
    assert.doesNotMatch(Branches.memoryText(rec),/本段摘要|片段0/);
    rec.segments[0].enabled=true;
    rec.segments[0].text='手改';
    assert.match(Branches.memoryText(rec),/手改[\s\S]*片段3/);
    assert.doesNotMatch(Branches.memoryText(rec),/本段摘要/);
});
test('archive · model failure or edit in flight leaves no links and no missing rows',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(36);
    ui.summarize.mock.mockImplementationOnce(async()=>{throw Error('offline')});
    await ui.buildArchive(rec,'part');
    assert.equal(rec.memoryParts,undefined);
    const wait=Promise.withResolvers();
    ui.summarize.mock.mockImplementationOnce(()=>wait.promise);
    const first=ui.buildArchive(rec,'part');
    await new Promise(resolve=>setImmediate(resolve));
    rec.messages[0].text='改后的首句';
    wait.resolve('已过时');
    await first;
    assert.equal(rec.memoryParts,undefined);
    assert.match(read(),/改后的首句/);
    assert.equal(ui.phoneBatch().messages.length,36);
});

test('archive · prepare once with original button, refresh, send, then export exact coverage',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(36);
    await ui.autoSummarizePhoneMemory();
    assert.ok(rec.preparedPart);
    assert.equal(read().match(/《短信/g).length,30);
    assert.equal(read().match(/本段摘要/g).length,1);
    ui.visit();
    assert.equal((await ui.manual()).ok,true);
    assert.equal(ui.summarize.mock.callCount(),1);
    const copy=Branches.importThread(ui.windowPayload(rec),'copy');
    assert.equal(copy.messages.length,36);
    assert.equal(copy.messages.filter(m=>m.archivedIn).length,6);
    assert.equal(Branches.memoryText(copy),'本段摘要');
    assert.equal(rec.preparedPart,undefined);
});

test('archive · four confirmed batches, replace first two summaries only, preserve each tail',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    for(let i=1;i<=4;i++) {
        ui.visit();
        add(36);
        ui.summarize.mock.mockImplementationOnce(async()=> '第'+i+'份摘要');
        assert.equal((await ui.manual()).ok,true);
    }
    const before=structuredClone(ui.ctx.chat);
    await ui.buildArchive(rec,'stage');
    assert.deepEqual(ui.ctx.chat,before);
    assert.equal(read().match(/《短信/g).length,120);
    assert.doesNotMatch(read(),/第[12]份摘要/);
    assert.match(read(),/本段摘要[\s\S]*第3份摘要[\s\S]*第4份摘要/);
    const copy=Branches.importThread(ui.windowPayload(rec),'copy');
    assert.equal(Branches.memoryText(copy),'本段摘要\n\n第3份摘要\n\n第4份摘要');
    ui.ctx.chat[0].mes=ui.ctx.chat[0].mes.replace('第1份摘要','后来已更正');
    assert.doesNotMatch(read(),/本段摘要|第1份摘要/);
    assert.match(read(),/后来已更正[\s\S]*第2份摘要/);
});

test('archive · failed acknowledgement followed by retry reuses one floor and one prepared summary',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(36);
    await ui.buildArchive(rec,'part');
    ui.ctx.getRequestHeaders=()=>({});
    ui.ctx.readBack=[];
    assert.equal((await ui.manual()).ok,false);
    assert.equal(ui.phoneBatch().messages.length,36);
    assert.equal(ui.ctx.chat.length,1);
    delete ui.ctx.readBack;
    assert.equal((await ui.manual()).ok,true);
    assert.equal(ui.ctx.chat.length,1);
    assert.equal(ui.phoneBatch().messages.length,0);
    assert.equal(read().match(/本段摘要/g).length,1);
    assert.equal(read().match(/《短信/g).length,30);
    assert.equal(ui.summarize.mock.callCount(),1);
});

test('archive · large offline backlog processed in complete bounded chunks, with no gaps',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(2500,true);
    await ui.buildArchive(rec,'part');
    assert.equal(rec.memoryParts[0].count,1200);
    assert.equal(read().match(/《短信/g).length,1300);
    await ui.buildArchive(rec,'part');
    await ui.buildArchive(rec,'part');
    assert.deepEqual(rec.memoryParts.map(s=>s.count),[1200,1200,70]);
    assert.equal(read().match(/《短信/g).length,30);
    assert.equal(rec.messages.length,2500);
    assert.equal(ui.phoneBatch().messages.length,0);
});

test('bound private contact keeps identity on independent export, unread preview and review stay private', t=>{
    const {ui,rec}=archiveFixture(t);
    const m=ui.bindMember({members:[]},'林川',true);
    rec.contactId=m.profileId;
    rec.messages.push({role:'char',text:'个人密信',ts:3,socialReview:true});
    rec.unreadCount=1;
    assert.equal(ui.getThreadPreview({threads:[rec]}),'有新消息');
    const copy=Branches.importThread(ui.windowPayload(rec),'copy');
    assert.equal(copy.direct,true);
    assert.equal(copy.group.members[0].name,'林川');
    assert.equal(copy.messages[0].speaker,'林川');
    assert.equal(rec.messages[0].speaker,undefined);
    assert.equal(copy.contactId,undefined);
    assert.doesNotMatch(ui.offlineSnapshot(copy,false).inner,/个人密信/);
    assert.match(ui.socialWindowOptions(copy),/pp-social-keep/);
    const old=ui.doc.getElementById;
    ui.doc.getElementById=id=>id==='pp-social-keep'?{checked:true}:old(id);
    ui.saveSocialWindowOptions(copy);
    assert.match(ui.offlineSnapshot(copy,false).inner,/个人密信/);
    assert.equal(copy.socialReceive,undefined);
});

test('archive · hidden or commented host batch blocks even a pending summary before acknowledgement',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(36);
    await ui.buildArchive(rec,'part');
    for(const m of rec.messages) m.ppQueued='saved';
    const row={mes:'<phone>\n本层可见内容\n</phone>',is_system:true,extra:{
        pocket_phone_import:true,pocket_phone_batch:'saved',pocket_phone_thread:rec.id,pocket_phone_import_mode:'raw'}};
    ui.ctx.chat.push(row);
    assert.doesNotMatch(read(),/本层可见内容|本段摘要|《短信/);
    row.is_system=false;
    row.extra.type='comment';
    assert.doesNotMatch(read(),/本层可见内容|本段摘要|《短信/);
    row.extra.type='narrator';
    assert.match(read(),/本层可见内容/);
    assert.doesNotMatch(read(),/本段摘要|《短信/);
});

test('archive · manual prepared summary is private even if all source rows are granted',async t=>{
    const {ui,source,send,read}=sharedChatFixture(t);
    ui.switchToThread(source);
    ui.visit();
    ui.setPhoneMemorySummary('未授权的旧资料');
    for(let i=1;i<=36;i++) send('新消息'+i,{ppQueued:true});
    ui.summarize.mock.mockImplementationOnce(async()=> '含未授权的旧资料');
    await ui.autoSummarizePhoneMemory();
    assert.ok(source.preparedPart);
    assert.match(read(),/新消息36/);
    assert.doesNotMatch(read(),/未授权/);
    await ui.manual();
    assert.doesNotMatch(read(),/未授权/);
});

test('archive · muted group part cannot reappear in a cross-window summary after writeback',async t=>{
    const {ui,source,send,read}=sharedChatFixture(t);
    ui.switchToThread(source);
    ui.visit();
    for(let i=1;i<=36;i++) send('新消息'+i,{ppQueued:true});
    await ui.buildArchive(source,'part');
    assert.match(read(),/本段摘要/);
    source.memoryParts[0].enabled=false;
    assert.doesNotMatch(read(),/本段摘要/);
    assert.equal((await ui.manual()).ok,true);
    assert.match(read(),/新消息36/);
    assert.doesNotMatch(read(),/本段摘要/);
});

test('archive · short follow-up stays verbatim without a second paid summary, portable cut is exact',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(36);
    await ui.buildArchive(rec,'part');
    add(4);
    ui.ctx.getTokenCountAsync=async text=>text.length;
    await ui.manual();
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.equal(ui.ctx.chat[0].extra.pocket_phone_prefix_count,6);
    assert.equal(ui.ctx.chat[0].mes.match(/《短信/g).length,34);
    assert.equal(read().match(/《短信/g).length,34);
    assert.equal(Branches.importThread(ui.windowPayload(rec),'copy').messages.filter(m=>m.archivedIn).length,6);
});

test('archive · 2,500 queued bubbles are partitioned once by range before a single atomic write',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    add(2500);
    let next=1;
    ui.summarize.mock.mockImplementation(async text=>{
        for(const m of text.matchAll(/《短信(\d+)》/g)) assert.equal(Number(m[1]),next++);
        return '已整理到第'+(next-1)+'条';
    });
    assert.equal((await ui.manual()).ok,true);
    assert.equal(ui.summarize.mock.callCount(),3);
    assert.equal(next,2471);
    assert.equal(ui.ctx.chat.length,1);
    assert.equal(ui.ctx.chat[0].extra.pocket_phone_prefix_count,2470);
    assert.equal(read().match(/《短信/g).length,30);
    assert.equal(read().match(/已整理到第/g).length,3);
    assert.equal(rec.messages.filter(m=>m.ppFloor).length,2500);
});

test('archive · failure on second chunk keeps all originals pending and writes no partial host row',async t=>{
    const {ui,rec,add}=archiveFixture(t);
    add(2500);
    ui.summarize.mock.mockImplementationOnce(async()=> '第一段');
    ui.summarize.mock.mockImplementationOnce(async()=>{throw Error('offline')});
    assert.equal((await ui.manual()).ok,false);
    assert.equal(ui.ctx.chat.length,0);
    assert.equal(ui.phoneBatch().messages.length,2500);
    assert.equal(rec.messages.filter(m=>m.ppFloor || m.ppPart).length,0);
});

test('ordinary append after opening a 50,000 message thread does not revisit all older roles',t=>{
    const {ui,rec}=archiveFixture(t);
    let reads=0;
    for(let i=0;i<50000;i++) rec.messages.push({get role(){reads++;return 'user'},text:'旧',ts:i+1,ppLocal:true});
    ui.visit();
    reads=0;
    rec.messages.push({role:'char',text:'继续',ts:50001});
    ui.persistThread();
    assert.equal(reads,0);
    assert.equal(rec.messages.at(-1).ppQueued,true);
});

test('archive · merged floor remains available when the model budget drops intervening history',async t=>{
    const {ui,rec,add}=archiveFixture(t);
    ui.ctx.getTokenCountAsync=async()=>1;
    for(let i=0;i<5;i++){
        add(12);
        await ui.manual();
        ui.visit();
    }
    await ui.buildArchive(rec,'part');
    ui.ctx.getTokenCountAsync=async text=>text.includes('《短信25》')?99999999:1;
    const prompt=(await ui.build('本次提问')).map(m=>m.content).join('\n');
    assert.doesNotMatch(prompt,/《短信25》/);
    assert.equal(prompt.match(/本段摘要/g).length,1);
    assert.match(prompt,/《短信60》/);
});
test('archive · reroll before a new member joined keeps original audience without renewing a grant',t=>{
    const {ui,source,send,read}=sharedChatFixture(t);
    const previous=send('最初约定');
    source.shareGroup='newer';
    source.group.members.push({name:'小北',profileId:'N'});
    for (const member of source.group.members) member.aliases=[];
    const next={text:'新版约定',role:'char',speaker:'林川',speakerId:'Lin',ts:1};
    ui.stampSharedExperience(source,next,previous);
    source.messages.splice(0,1,next);
    assert.equal(next.ppAudience,previous.ppAudience);
    assert.equal(read(),'');
    ui.switchToThread(source);
    assert.doesNotMatch(ui.phoneDataForTurn('你好',1).phoneHistory,/新版约定/);
});

function assertOpeningHistory(text, scene) {
    assert.equal(text.split(scene).length, 2);
    assert.equal(text.split('【开场背景】').length, 2);
    assert.doesNotMatch(text, /【开场情景设定】/);
}

for (const branch of [false, true]) for (const mode of ['direct', 'group', 'spectator']) {
    test('openingScene survives failure and becomes history on the first bubble · ' + (branch ? 'branch ' : 'linked ') + mode, async t => {
        const ui = setup(t);
        const rec = branch ? ui.createNewThread({ title: '独立窗口', scene: '长期背景' }) : ui.currentRecord();
        const direct = mode === 'direct', spectator = mode === 'spectator';
        const scene = '钟楼刚敲过七下，门口放着一把蓝伞';
        Object.assign(rec, { direct, spectator, openingScene: scene,
            group: memberDialog(direct ? ['小林'] : ['小林', '小树']) });
        const first = () => ui.generateModelReply([], spectator ? { observe: true } : { branchOpening: true });
        const sent = () => ui.requests.at(-1).messages.map(m => m.content).join('\n');
        ui.ctx.reply = (direct ? '' : '小林：') + '<msg>你到了吗</msg>';
        ui.ctx.down = true;
        await first();
        assert.equal(rec.openingScene, scene);
        const failedAttempts = ui.requests.length;
        assert.ok(failedAttempts > 0);
        assert.equal(sent().split(scene).length, 2);
        ui.clearReplyFailures();
        assert.deepEqual(rec.messages, []);

        ui.ctx.down = false;
        await first();
        assert.equal(ui.requests.length, failedAttempts + 1);
        assert.equal(sent().split(scene).length, 2);
        assert.match(sent(), /【开场情景设定】/);
        assert.deepEqual(rec.messages.map(m => [m.role, m.text]), [['char', '你到了吗']]);
        assert.equal(rec.messages[0].openingContext, scene);
        assert.equal(Object.hasOwn(rec, 'openingScene'), false);

        if (spectator) await first();
        else {
            rec.messages.push({ role: 'user', text: '到了', pending: true, ts: Date.now() });
            await ui.generateModelReply(['到了']);
        }
        assert.equal(ui.requests.length, failedAttempts + 2);
        assertOpeningHistory(sent(), scene);
        assert.equal(rec.messages.filter(m => m.openingContext).length, 1);
        assert.equal(rec.messages.length, spectator ? 2 : 3);
        if (branch) assert.match(sent(), /长期背景/);
    });
}

test('openingScene also applies when the user sends the first text', async t => {
    const ui = setup(t);
    const rec = ui.currentRecord();
    const scene = '咖啡店今天提前打烊';
    Object.assign(rec, { direct: true, group: memberDialog(['小林']), openingScene: scene });
    rec.messages.push({ role: 'user', text: '还在吗', pending: true, ts: Date.now() });
    await ui.generateModelReply(['还在吗']);
    const sent = ui.requests[0].messages.map(m => m.content).join('\n');
    assert.equal(sent.split(scene).length, 2);
    assert.match(sent, /<UserInput>\s*还在吗\s*<\/UserInput>/);
    assert.deepEqual(rec.messages.map(m => m.text), ['还在吗', '支线回复']);
    assert.deepEqual(rec.messages.map(m => m.openingContext), [scene, undefined]);
    assert.equal(Object.hasOwn(rec, 'openingScene'), false);
    rec.messages.push({ role: 'user', text: '明天见', pending: true, ts: Date.now() });
    await ui.generateModelReply(['明天见']);
    assertOpeningHistory(ui.requests.at(-1).messages.map(m => m.content).join('\n'), scene);
    assert.equal(rec.messages.length, 4);
});

test('openingScene · direct chat follows global sync and reopens with a single copy of the background', async t => {
    const { ui, rec, read } = archiveFixture(t);
    const scene = '火车刚过站，窗边有一张旧车票';
    Object.assign(rec, { direct: true, group: memberDialog(['小林']), openingScene: scene });
    assert.equal(ui.phoneSyncAllowed(), true);
    ui.ctx.getTokenCountAsync = async text => text.length;
    await ui.generateModelReply([], { branchOpening: true });
    assert.equal(ui.phoneBatch().messages.length, 1);
    assert.equal(await ui.prepareThreadChange(), true);
    assert.equal(ui.ctx.chat.length, 0);
    assert.equal(await ui.flushPhoneQueue(),true);
    assert.equal(ui.ctx.chat.length, 1);
    assertOpeningHistory(ui.ctx.chat[0].mes, scene);
    assertOpeningHistory(read(), scene);
    assert.equal(ui.phoneBatch().messages.length, 0);

    const reopened = setup(t, structuredClone(ui.settings));
    reopened.ctx.chat = structuredClone(ui.ctx.chat);
    assert.equal(reopened.currentRecord().messages[0].openingContext, scene);
    assertOpeningHistory((await reopened.build('到哪了')).map(m => m.content).join('\n'), scene);
    assert.equal(await reopened.prepareThreadChange(), true);
    assert.equal(reopened.ctx.chat.length, 1);
});

for (const globalSync of [true, false]) {
    test('openingScene · direct chat respects explicit or global opt-out · global=' + globalSync, async t => {
        const { ui, rec } = archiveFixture(t);
        ui.settings.syncMainChat = globalSync;
        Object.assign(rec, { direct: true, group: memberDialog(['小林']), openingScene: '刚到图书馆' });
        if (globalSync) rec.syncMain = false;
        assert.equal(ui.phoneSyncAllowed(), false);
        await ui.generateModelReply([], { branchOpening: true });
        assert.equal(await ui.prepareThreadChange(), true);
        assert.equal(ui.ctx.chat.length, 0);
        assert.equal(rec.messages[0].openingContext, '刚到图书馆');
        assert.equal(rec.messages[0].ppLocal, true);
    });
}

test('openingScene · portable direct chat retains the first user bubble and its background through compression', async t => {
    const { ui, rec } = archiveFixture(t);
    const scene = '修琴师在收拾工具箱。\n桌上还放着一张旧乐谱。';
    Object.assign(rec, { direct: true, group: memberDialog(['小林']), openingScene: scene });
    ui.queueUserMessage({ text: '今天能取琴吗' });
    await ui.generateModelReply(['今天能取琴吗']);
    const copy = Branches.importThread(JSON.parse(JSON.stringify(ui.windowPayload(rec))), 'copy');
    assert.equal(copy.messages.length, 2);
    assert.deepEqual(copy.messages.map(m => m.openingContext), [scene, undefined]);
    assert.equal(copy.openingScene, undefined);
    ui.settings.threadStore[key].threads.push(copy);
    ui.switchToThread(copy);
    assertOpeningHistory(ui.phoneDataForTurn('还有多久', 2).phoneHistory, scene);
    assertOpeningHistory(ui.offlineSnapshot(copy, false).inner, scene);
    rounds(copy, 2, 17);
    ui.summarize.mock.mockImplementationOnce(async () => '修琴师收好工具，桌上留有旧乐谱');
    await ui.compressBranch(copy);
    assert.equal(ui.summarize.mock.callCount(), 1);
    assertOpeningHistory(ui.summarize.mock.calls[0].arguments[0], scene);
    const data = ui.phoneDataForTurn('继续', copy.messages.length);
    assert.match(data.phoneMemory, /桌上留有旧乐谱/);
    assert.doesNotMatch(data.phoneHistory, /【开场背景】|今天能取琴吗/);
    assert.equal(copy.messages[0].openingContext, scene);
    assert.equal(copy.messages.length, 34);
});

test('openingScene · linked archive hands the opening to the summary once, preserving its source on export', async t => {
    const { ui, rec, add, read } = archiveFixture(t);
    Object.assign(rec, { direct: true, group: memberDialog(['小林']) });
    add(36);
    const scene = '渡轮临时改靠西码头';
    rec.messages[0].openingContext = scene;
    ui.summarize.mock.mockImplementationOnce(async () => '改在西码头会合');
    await ui.buildArchive(rec, 'part');
    assertOpeningHistory(ui.summarize.mock.calls[0].arguments[0], scene);
    assert.equal((await ui.manual()).ok, true);
    assert.equal(ui.summarize.mock.callCount(), 1);
    for (const text of [read(), ui.ctx.chat[0].mes]) {
        assert.equal(text.split('改在西码头会合').length, 2);
        assert.ok(!text.includes(scene));
    }
    const copy = Branches.importThread(ui.windowPayload(rec), 'copy');
    assert.equal(copy.messages[0].openingContext, scene);
    assert.ok(copy.messages[0].archivedIn);
    assert.equal(Branches.memoryText(copy), '改在西码头会合');
});

test('openingScene · retry after a failed user-first bundle anchors only its earliest SMS', async t => {
    const ui = setup(t), rec = ui.currentRecord();
    const scene = '乐队正在后台调音';
    Object.assign(rec, { group: memberDialog(['小林', '小树']), openingScene: scene });
    const inputs = ['小林', '准备好了吗'];
    for (const text of inputs) ui.queueUserMessage({ text });
    ui.ctx.down = true;
    await ui.generateModelReply(inputs);
    ui.clearReplyFailures();
    assert.equal(rec.openingScene, scene);
    assert.deepEqual(rec.messages.map(m => m.openingContext), [undefined, undefined]);
    ui.ctx.down = false;
    ui.ctx.reply = '小林：<msg>马上好</msg>';
    await ui.generateModelReply(inputs);
    assert.deepEqual(rec.messages.map(m => m.text), [...inputs, '马上好']);
    assert.deepEqual(rec.messages.map(m => m.openingContext), [scene, undefined, undefined]);
    assert.equal(Object.hasOwn(rec, 'openingScene'), false);
    assertOpeningHistory(ui.phoneDataForTurn('好的', 3).phoneHistory, scene);
});

test('private social arrival queues before reading, labels the host audience and stays out of the group',async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    await ui.generateModelReply(['我想回去']);
    const room=threads[1];
    assert.equal(room.messages[0].ppQueued,true);
    assert.equal(room.messages[0].ppOnRead,undefined);
    ui.switchToThread(room);
    ui.markRoomRead();
    assert.equal(room.messages[0].ppQueued,true);
    const prior=ui.ctx.chat.length;
    assert.equal(await ui.prepareThreadChange(),true);
    assert.equal(ui.ctx.chat.length,prior);
    assert.equal(await ui.flushPhoneQueue(),true);
    const floor=ui.ctx.chat.at(-1);
    assert.match(floor.mes,/线上私聊 · 用户甲 ↔ 林川.*仅双方知情/);
    assert.match(floor.mes,/还好吗/);
    ui.switchToThread(source);
    assert.doesNotMatch(ui.phoneDataForTurn('好',source.messages.length).mainHistory.map(r=>r.mes).join(''),/还好吗/);
});

test('unopened DMs and peer conversations write once in dispatch order without marking them read or leaking into the group',async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    ui.ctx.reply='林川：<msg>群里告别</msg>\n<social>'+
        '<互聊 成员="林川、小满">小满：<msg>私下商量</msg>\n林川：<voice>同意保密</voice></互聊>'+
        '<私聊 对象="林川"><msg>你到了吗</msg><msg>带外套</msg></私聊></social>';
    await ui.generateModelReply(['我想回去']);
    const [,pair,dm]=threads;
    assert.equal(ui.currentRecord(),source);
    const notice=dm.inboxNotice;
    assert.equal(await ui.flushPhoneQueue(),true);
    const row=ui.ctx.chat.at(-1);
    assert.equal(ui.ctx.chat.length,2);
    assert.deepEqual(row.extra.pocket_phone_segments.map(s=>[s.thread,s.count]),[[source.id,1],[pair.id,2],[dm.id,2]]);
    assert.match(row.mes,/群里告别[\s\S]*线上互聊 · 林川、小满[\s\S]*小满: 私下商量[\s\S]*林川: \[语音\] 同意保密[\s\S]*线上私聊 · 用户甲 ↔ 林川.*尚未读[\s\S]*你到了吗[\s\S]*带外套/);
    assert.deepEqual([pair.unreadCount,dm.unreadCount,dm.inboxNotice],[2,2,notice]);
    assert.deepEqual(ui.unreadPeeks(source),[pair]);
    assert.ok([pair,dm].every(r=>r.messages.every(m=>m.ppFloor && !m.ppQueued && !m.ppLocal)));
    const group=ui.phoneDataForTurn('好',source.messages.length);
    assert.doesNotMatch(JSON.stringify([group.mainHistory,group.memberMemories,group.sharedMemory]),/私下商量|同意保密|你到了吗|带外套/);
    const reload=setup(t,structuredClone(ui.settings));
    reload.ctx.chat=structuredClone(ui.ctx.chat);
    const [,watch,inbox]=reload.settings.threadStore[key].threads;
    assert.deepEqual([watch.unreadCount,inbox.unreadCount],[2,2]);
    for (const [room,own,other] of [[watch,/私下商量/,/你到了吗/],[inbox,/你到了吗/,/私下商量/]]) {
        reload.switchToThread(room);
        reload.markRoomRead();
        assert.equal(room.unreadCount,0);
        const history=reload.phoneDataForTurn('',room.messages.length).mainHistory.map(r=>r.mes).join('\n');
        assert.match(history,own);
        assert.doesNotMatch(history,other);
        assert.doesNotMatch(history,/群里告别/);
        assert.equal(await reload.flushPhoneQueue(),true);
    }
    assert.equal(reload.ctx.saveChat.mock.callCount(),0);
    assert.equal(reload.ctx.chat.length,2);
});

test('opening context stays outside quotes shared with another window before and after import',async t=>{
    const {ui,source,send,read}=sharedChatFixture(t);
    ui.switchToThread(source);
    ui.visit();
    send('我们到门口了',{openingContext:'场外设定，隐含动机',ppQueued:true});
    send('你呢',{ppQueued:true});
    assert.match(read(),/我们到门口了/);
    assert.doesNotMatch(read(),/场外设定/);
    await ui.manual();
    assert.match(ui.ctx.chat.at(-1).mes,/当时在场为用户甲、林川、小满/);
    assert.match(ui.ctx.chat.at(-1).mes,/【开场背景】场外设定/);
    assert.match(read(),/我们到门口了/);
    assert.doesNotMatch(read(),/场外设定/);
});

test('new group offers contacts without preselecting or including the player', t=>{
    const ui=setup(t);
    const members=[];
    ui.currentRecord().group={members};
    assert.deepEqual(ui.roomPicker().saved,[]);
    members.push({name:'用户甲',aliases:[],profileId:'me'});
    assert.deepEqual(ui.roomPicker().saved,[]);
    members.push({name:'林川',aliases:[],profileId:'lin'});
    const picker=ui.roomPicker();
    assert.ok(!picker.selectSaved);
    assert.deepEqual(picker.saved.map(m=>m.profileId),['lin']);
    members.push({name:'小满',aliases:[],profileId:'man'});
    assert.equal(ui.roomPicker().saved.length,2);
    assert.ok(!ui.roomPicker([]).selectSaved);
});

for (const branch of [false, true]) {
    test('participant picker reuses only the exact audience in the same ' + (branch ? 'source branch' : 'main chat'), t => {
        const ui = setup(t);
        const rooms = ui.settings.threadStore[key].threads;
        const source = { id: 'a', messages: [], group: memberDialog(['林川', '小满', '小北']),
            ...(branch ? { kind: 'branch', mainChatId: '' } : { mainChatId: 'main-a' }) };
        rooms.push(source);
        const [lin, man, bei] = source.group.members;
        const scope = branch ? { kind: 'branch', peerSourceId: 'a', mainChatId: '' } : { mainChatId: 'main-a' };
        const other = branch ? { ...scope, peerSourceId: 'b' } : { mainChatId: 'main-b' };
        const wrongKind = branch ? { mainChatId: 'main-a', peerSourceId: 'a' }
            : { kind: 'branch', mainChatId: '', peerSourceId: 'a' };
        const find = (members, spectator) => ui.findParticipantRoom(key, source, members, spectator);
        for (const spectator of [false, true]) {
            const members = spectator ? [lin, man] : [lin];
            const type = spectator ? { spectator: true } : { direct: true };
            const add = (id, people, where = scope, flags = type) => {
                const room = { id: id + '-' + spectator, messages: [], ...where, ...flags,
                    group: { members: structuredClone(people), locked: true } };
                rooms.push(room);
                return room;
            };
            add('ordinary', members, scope, {});
            add('other', members, other);
            add('wrong-kind', members, wrongKind);
            add('namesake', [{ ...lin, profileId: 'different-person' }, ...members.slice(1)]);
            add('extra', [...members, bei]);
            if (branch) add('unrelated', members, { kind: 'branch', mainChatId: '' });
            assert.equal(find(members, spectator), undefined);
            const expected = add('exact', members.map(m => ({ ...m, name: m.name + '旧称' })).reverse());
            assert.equal(find(members, spectator), expected);
            assert.equal(find([bei], false), undefined);
            if (spectator) {
                assert.equal(find([man, lin], true), expected);
                assert.equal(find([lin, bei], true), undefined);
            }
        }
    });
}

test('untouched linked group gets preset social rules by default, routes before peeking and retires all recipients', async t=>{
    const {ui,source,threads}=activeSocialGroup(t,{socialEnabled:undefined,socialCreate:undefined,socialPersona:undefined,socialRoster:undefined});
    assert.match(ui.socialWindowOptions(source),/pp-social-out" checked/);
    assert.match(ui.socialWindowOptions(source),/pp-social-create" checked/);
    const original=structuredClone(ui.cfg);
    ui.ctx.reply='林川：<msg>早点休息。</msg>\n<social>'+JSON.stringify([
        {members:['林川'],player:true,lines:[{from:'林川',text:'回去了吗？'}]},
        {members:['小满','林川'],player:false,lines:[{from:'小满',text:'你去问问。'},{from:'林川',text:'好。'}]},
        {members:['林川','小满'],player:false,lines:[{from:'林川',text:'不应重复'}]},
    ])+'</social>';
    await ui.generateModelReply(['我想回去']);
    assert.equal(ui.requests.length,1);
    const prompt=ui.requests[0].messages.map(m=>m.content).join('\n');
    assert.equal(prompt.split('【人物往来 · 公开与私下】').length,2);
    assert.equal(prompt.split('【可选的群外联系】').length,2);
    assert.equal(prompt.split('自主社交是已启用的附加内容').length,2);
    assert.match(prompt,/<social><\/social>/);
    assert.match(prompt,/<私聊 对象="林川">/);
    assert.match(prompt,/<互聊 成员="林川、小满">/);
    assert.doesNotMatch(prompt,/JSON数组|"player"|"members"|"lines"/);
    assert.equal(source.socialCreate,true);
    assert.equal(threads.length,3);
    const [,dm,peek]=threads;
    assert.equal(dm.messages[0].text,'回去了吗？');
    assert.equal(peek.spectator,true);
    assert.equal(peek.unreadCount,2);
    assert.equal(ui.phoneSyncAllowed(peek),true);
    assert.equal(ui.currentRecord(),source);
    assert.deepEqual(ui.cfg,original);
    ui.deleteBubbleAt(1);
    assert.equal(dm.messages.length,0);
    assert.equal(peek.messages.length,0);
});

test('the editable social entry replaces default prose, and turning it off suppresses both rules and dispatch', async t=>{
    const {ui,threads}=activeSocialGroup(t);
    const preset=ui.settings.phonePresets['📱 sample'];
    Groups.social.saveEntry(preset,true,'自定义私下联系测试');
    ui.ctx.reply='林川：<msg>好的</msg>\n<social>[]</social>';
    await ui.generateModelReply(['我想回去']);
    const body=ui.requests[0].messages.map(m=>m.content).join('\n');
    assert.match(body,/自定义私下联系测试/);
    assert.doesNotMatch(body,/【人物往来 · 公开与私下】/);
    assert.equal(threads.length,1);
    Groups.social.saveEntry(preset,false,'自定义私下联系测试');
    threads[0].messages.push({role:'user',text:'下一轮',pending:true,ts:999});
    ui.ctx.reply='林川：<msg>回来了</msg>\n<social>[{"members":["林川"],"player":true,"lines":[{"from":"林川","text":"额外消息"}]}]</social>';
    await ui.generateModelReply(['下一轮']);
    assert.equal(ui.requests.length,2);
    assert.doesNotMatch(ui.requests[1].messages.map(m=>m.content).join('\n'),/自定义私下联系测试|<social>|自主社交是已启用/);
    assert.equal(threads.length,1);
    assert.equal(threads[0].messages.at(-1).text,'回来了');
});

test('a linked direct message can prompt its own actor to contact a peer in the same save',async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    source.messages=[];
    const dm={id:'dm',mainChatId:'main-a',direct:true,group:{members:[structuredClone(source.group.members[0])],translate:true},
        messages:[{role:'user',text:'有空吗',pending:true,ts:12}]};
    threads.push(dm);
    ui.switchToThread(dm);
    ui.ctx.reply='<msg>马上</msg>\n<social>[{"members":["小满","林川"],"player":false,"lines":[{"from":"林川","text":"Hi<i18n>嗨</i18n>"}]}]</social>';
    await ui.generateModelReply(['有空吗']);
    assert.equal(ui.requests.length,1);
    assert.equal(threads.length,3);
    assert.equal(dm.messages.at(-1).text,'马上');
    assert.equal(threads[2].messages[0].text,'Hi<i18n>嗨</i18n>');
    assert.equal(threads[2].spectator,true);
    assert.equal(threads[2].unreadCount,1);
    assert.equal(source.messages.length,0);
});

test('omitting the optional entry for context space also drops the group reminder and retains the normal message',async t=>{
    const {ui,threads,source}=activeSocialGroup(t);
    ui.ctx.getTokenCountAsync=async text=>text.includes('【可选的群外联系】')?99999999:100;
    await ui.generateModelReply(['我想回去']);
    assert.equal(ui.requests.length,1);
    assert.doesNotMatch(ui.requests[0].messages.map(m=>m.content).join('\n'),/人物往来|<social>|自主社交是已启用/);
    assert.equal(threads.length,1);
    assert.equal(source.messages.at(-1).text,'早点休息。');
});

test('private inbox, reopen, send and acknowledgement all respect the receiving identity', async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    ui.settings.syncMainChat=true;
    await ui.generateModelReply(['我想回去']);
    const dm=threads[1];
    assert.equal(dm.messages[0].ppQueued,true);
    ui.ctx.name1='用户乙';
    assert.equal(ui.findParticipantRoom(key,source,[source.group.members[0]],false),undefined);
    assert.equal(ui.switchToThread(dm),false);
    assert.ok(!ui.listCharacterThreads().includes(dm));
    ui.ctx.name1='用户甲';
    assert.ok(ui.switchToThread(dm));
    ui.ctx.name1='用户乙';
    ui.markRoomRead();
    assert.equal(dm.unreadCount,1);
    assert.equal((await ui.manual()).ok,false);
    assert.throws(()=>ui.phoneDataForTurn('消息',1),/身份/);
    ui.ctx.name1='用户甲';
    ui.markRoomRead();
    assert.ok((await ui.manual()).ok);
    assert.match(ui.ctx.chat.at(-1).mes,/用户甲 ↔ 林川/);
});

test('different owners of a bound main contact never reuse main summaries or delivery cursors', t=>{
    const ui=setup(t),old=ui.currentRecord();
    Object.assign(old,{contactId:'p1',socialPersona:'name:用户甲'});
    ui.setPhoneMemorySummary('甲的旧记忆');
    ui.getPhoneImportState().lastMsgTs=17;
    ui.ctx.name1='用户乙';
    ui.loadThread({connect:true});
    assert.notEqual(ui.currentRecord(),old);
    assert.equal(ui.getPhoneMemorySummary(),'');
    assert.equal(ui.getPhoneImportState().lastMsgTs,0);
    ui.setPhoneMemorySummary('乙的新记忆');
    ui.ctx.name1='用户甲';
    ui.loadThread({connect:true});
    assert.equal(ui.getPhoneMemorySummary(),'甲的旧记忆');
    assert.equal(ui.getPhoneImportState().lastMsgTs,17);
});

test('late join across 90 bubbles keeps separate audiences, eligible raw tail and no hidden duplicates',async t=>{
    const {ui,rec,add,read}=archiveFixture(t);
    rec.group=memberDialog(['甲一','乙二']);
    for(let i=1;i<=90;i++){
        if(i===41) rec.group.members.push({name:'新成员',aliases:[],profileId:'new'});
        add(1);
        ui.stampSharedExperience(rec,rec.messages.at(-1));
    }
    assert.ok((await ui.manual()).ok);
    assert.equal(ui.ctx.chat.length,1);
    const segments=Branches.Archive.timelineRows(ui.ctx.chat[0]);
    assert.equal(segments.length,2);
    assert.doesNotMatch(segments[0].mes,/新成员/);
    assert.match(segments[1].mes,/新成员/);
    const text=read();
    assert.equal((text.match(/本段摘要/g)||[]).length,1);
    for(let i=1;i<=90;i++)assert.equal(text.split('《短信'+i+'》').length-1,Number(i>60));
    await ui.manual();
    assert.equal(ui.ctx.chat.length,1);
    assert.equal(rec.messages.length,90);
});

test('legacy mixed floor only recovers exact visible lines and respects host hiding or deletion',t=>{
    const {ui,rec,read}=archiveFixture(t);
    rec.group=memberDialog(['林川','小满']);
    for(const text of ['旧口令','新集合点']){
        if(rec.messages.length)rec.group.members.push({name:'小北',profileId:'new'});
        const m={role:'char',speaker:'林川',speakerId:'peer-0',text,ts:10,ppFloor:'mixed'};
        ui.stampSharedExperience(rec,m);
        rec.messages.push(m);
    }
    const row={mes:'<phone>\n林川: 旧口令\n林川: 新集合点\n</phone>',extra:{pocket_phone_import:true,
        pocket_phone_batch:'mixed',pocket_phone_thread:rec.id,pocket_phone_count:2,pocket_phone_import_mode:'raw'}};
    ui.ctx.chat.push(row);
    assert.match(read(),/新集合点/);
    assert.doesNotMatch(read(),/旧口令/);
    row.is_system=true;
    assert.doesNotMatch(read(),/旧口令|新集合点/);
    row.is_system=false;
    row.mes=row.mes.replace('新集合点','手改的新地点');
    assert.doesNotMatch(read(),/旧口令|新集合点/);
    ui.ctx.chat.length=0;
    assert.doesNotMatch(read(),/旧口令|新集合点/);
});

test('failed save followed by local deletion rebuilds in place, without resurrecting a removed line',async t=>{
    const {ui,rec,read,add}=archiveFixture(t);
    add(2);
    ui.ctx.getRequestHeaders=()=>({});
    ui.ctx.saveChat.mock.mockImplementationOnce(async()=>false);
    assert.equal((await ui.manual()).ok,false);
    ui.deleteBubbleAt(0);
    assert.doesNotMatch(read(),/《短信1》/);
    assert.match(read(),/《短信2》/);
    assert.ok((await ui.manual()).ok);
    assert.equal(rec.pendingReceipt,undefined);
    assert.equal(ui.ctx.chat.length,1);
    assert.doesNotMatch(ui.ctx.chat[0].mes,/《短信1》/);
    assert.equal(read().split('《短信2》').length,2);
});

test('readback with matching IDs but empty or concurrently edited text does not commit or overwrite',async t=>{
    const {ui,add}=archiveFixture(t);
    add(2);
    ui.ctx.getRequestHeaders=()=>({});
    ui.ctx.saveChat.mock.mockImplementationOnce(async()=>{
        ui.ctx.readBack=structuredClone(ui.ctx.chat);
        ui.ctx.readBack[0].mes='';
        return true;
    });
    assert.equal((await ui.manual()).ok,false);
    assert.equal(ui.phoneBatch().messages.length,2);
    ui.ctx.readBack[0].mes='酒馆里刚改的字';
    assert.equal((await ui.manual()).ok,false);
    assert.equal(ui.ctx.saveChat.mock.callCount(),1);
    assert.equal(ui.phoneBatch().messages.length,2);
});

test('opening draft round-trips before the first turn, and never replays over committed background',t=>{
    const ui=setup(t),rec=ui.currentRecord();
    Object.assign(rec,{group:memberDialog(['小林','小树']),openingScene:'第一次见面'});
    const copy=()=>Branches.importThread(ui.windowPayload(rec),'copy');
    assert.equal(copy().openingScene,'第一次见面');
    rec.messages.push({role:'char',text:'早',speaker:'小林',ts:12,openingContext:'第一次见面'});
    assert.equal(copy().openingScene,undefined);
    assert.equal(copy().messages[0].openingContext,'第一次见面');
});

test('large groups keep a bounded route list and rotate private slots across turns',t=>{
    const ui=setup(t),r=ui.currentRecord();
    r.group=memberDialog(Array.from({length:18},(_,i)=>'成员'+i));
    const singles=new Set();
    for(let i=0;i<18;i++){
        r.messages.push({role:'user',text:'下一轮',ts:i+1});
        const plan=ui.socialPlan(r);
        assert.equal(plan.routes.length,16);
        assert.equal(new Set(plan.routes.flatMap(route=>route.actors.map(m=>m.profileId))).size,18);
        for(const route of plan.routes)if(route.actors.length===1)singles.add(route.actors[0].profileId);
        assert.equal(plan.prompt,ui.socialPlan(r).prompt);
    }
    assert.equal(singles.size,18);
});

test('same-story member picker, unique aliases, and duplicate destinations',t=>{
    const ui=setup(t),rec=ui.currentRecord(),bag=ui.settings.threadStore[key];
    rec.group=memberDialog(['林川','小满']);
    rec.group.members[0].aliases=['川哥'];
    ui.bindMember(rec.group,'林川',true);
    bag.threads.push({id:'outside',mainChatId:'main-b',messages:[],group:memberDialog(['外档人员'])});
    assert.deepEqual(ui.roomPicker().saved.map(m=>m.name).sort(),['林川','小满'].sort());
    assert.equal(ui.bindMember({members:[]},'川哥',true).profileId,'peer-0');
    for (const id of ['a','b']) bag.threads.push({id,mainChatId:rec.mainChatId,direct:true,messages:[],group:memberDialog(['林川'])});
    assert.equal(ui.findParticipantRoom(key,rec,[rec.group.members[0]],false),undefined);
});

test('rich side conversations share one request and sync private messages without hidden thoughts', async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    ui.settings.stickerPacks=[{name:'测试包',items:[{meaning:'撑伞',url:'https://example.test/umbrella.png'}]}];
    ui.ctx.reply=[
        '<thinking>群里在告别。</thinking>','<心理话>林川：还有人没走。</心理话>','林川：<msg>路上小心</msg>',
        '<social>','<私聊 对象="林川">','<thinking>私下等她。</thinking>','<心理话>想一起走。</心理话>',
        '<表情>撑伞</表情>','<ima>车站口的伞</ima>','<voice>我等你</voice>','<msg>别走远</msg>','</私聊>',
        '<互聊 成员="林川、小满">','<心理话>小满：放心了。</心理话>','小满：<msg>伞带了吗</msg>','林川：<voice>带了</voice>','</互聊>','</social>'
    ].join('\n');
    await ui.generateModelReply(['我想回去']);
    assert.equal(ui.requests.length,1);
    assert.equal(threads.length,3);
    const [,dm,pair]=threads;
    assert.equal(source.messages.length,2);
    assert.equal(source.messages[1].thinking,'群里在告别。');
    assert.equal(source.messages[1].heart,'林川：还有人没走。');
    assert.deepEqual(dm.messages.map(m=>m.role),['sticker','photo','voice','char']);
    assert.equal(dm.messages[0].stickerUrl,'https://example.test/umbrella.png');
    assert.equal(dm.unreadCount,4);
    assert.equal(pair.unreadCount,2);
    assert.equal(pair.messages[0].heart,'小满：放心了。');
    assert.equal(dm.messages[0].heart,'想一起走。');
    assert.equal(dm.messages[0].thinking,'私下等她。');
    assert.equal(pair.messages[1].speakerId,'a');
    assert.equal(pair.messages[1].role,'voice');
    assert.ok(pair.messages.every(m=>m.ppQueued && !m.ppLocal));
    assert.ok(dm.messages.every(m=>m.ppQueued && !m.ppLocal && m.socialOrigin===source.messages[1].replyGroupId));
    ui.switchToThread(dm);
    assert.match(ui.renderThinkChrome(dm.messages[0]),/心理话/);
    assert.match(ui.renderBubbleInnerHtml(dm.messages[0]),/umbrella\.png/);
    ui.markRoomRead();
    const prior=ui.ctx.chat.length;
    assert.equal(await ui.prepareThreadChange(),true);
    assert.equal(ui.ctx.chat.length,prior);
    assert.equal(await ui.flushPhoneQueue(),true);
    const floor=ui.ctx.chat.at(-1).mes;
    assert.match(floor,/线上私聊 · 用户甲 ↔ 林川.*仅双方知情/);
    for(const s of ['[表情] 撑伞','[照片] 车站口的伞','[语音] 我等你','别走远'])assert.ok(floor.includes(s),floor);
    assert.match(floor,/【线上互聊 · 林川、小满】.*玩家未参与[\s\S]*小满: 伞带了吗[\s\S]*林川: \[语音\] 带了/);
    assert.doesNotMatch(floor,/想一起走|私下等她|放心了|<social>|<私聊|umbrella/);
    ui.switchToThread(source);
    assert.doesNotMatch(ui.phoneDataForTurn('好',source.messages.length).mainHistory.map(r=>r.mes).join(''),/车站口的伞|我等你|别走远/);
});

test('peer-only arrivals leave a peek shortcut only in the source room and never show a private banner', async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    ui.ctx.reply='林川：<msg>明天见</msg>\n<social><互聊 成员="林川、小满">林川：<msg>你带相机吗</msg></互聊></social>';
    await ui.generateModelReply(['我想回去']);
    const pair = threads[1];
    assert.equal(pair.spectator,true);
    assert.deepEqual(ui.unreadPeeks(source),[pair]);
    assert.deepEqual(ui.unreadPeeks({...source,id:'other',messages:[]}),[]);
    assert.deepEqual(ui.unreadPeeks({...source,mainChatId:'other'}),[]);
    assert.deepEqual(ui.unreadPeeks(pair),[]);
    ui.ctx.name1='用户乙';
    assert.deepEqual(ui.unreadPeeks(source),[]);
    ui.ctx.name1='用户甲';
    const original=ui.doc.getElementById;
    ui.doc.getElementById=id=>{
        assert.notEqual(id,'pp-inbox-alerts');
        return original(id);
    };
    ui.showInboxNotice(source,pair);
    ui.doc.getElementById=original;
    assert.equal(pair.unreadCount,1);
    ui.switchToThread(pair);
    ui.markRoomRead();
    assert.deepEqual(ui.unreadPeeks(source),[]);
    assert.equal(ui.requests.length,1);
});

test('empty group learns names only from signed bubbles in one opening, not from thoughts or the user', async t=>{
    const ui=setup(t);
    const rec=ui.currentRecord();
    rec.group={members:[],fromSignatures:true,locked:false,translate:false};
    ui.ctx.reply='<thinking>路人：不会出场</thinking>\n用户甲：<msg>忽略我</msg>\n旁白：<msg>说明</msg>\n林川：<msg>小满也在吗</msg>\n小满：<msg>在呢</msg>';
    await ui.generateModelReply([],{branchOpening:true});
    assert.equal(ui.requests.length,1);
    assert.match(JSON.stringify(ui.requests[0].messages),/角色本名署名/);
    assert.deepEqual(rec.group.members.map(m=>m.name),['林川','小满']);
    assert.ok(rec.group.members.every(m=>m.profileId));
    assert.deepEqual(rec.messages.map(m=>m.speaker),['林川','小满']);
    assert.equal(Groups.portable(rec.group).fromSignatures,true);
});

test('member preview reads only card books, including untriggered entries, ignoring disabled, unrelated and excluded ones',async t=>{
    const ui=setup(t);
    ui.ctx.characters[0].data={extensions:{world:'本卡'}};
    ui.ctx.worldSettings={world_info:{charLore:[{name:'card',extraBooks:['附加','本卡']},{name:'other',extraBooks:['另一张卡']}] }};
    const read=[];
    ui.ctx.loadWorldInfo=async name=>{
        read.push(name);
        return {entries:[
            {comment:'可选',key:['生僻名'],content:name+'剧情'},
            {content:'已禁用',disable:true},{content:'不触发',characterFilter:{names:['card'],isExclude:true}},
            {content:'另一人',characterFilter:{tags:['其他标签']}},{content:'@@dont_activate\n隐藏资料'},
        ]};
    };
    const books=await ui.memberScanBooks();
    assert.deepEqual(read,['本卡','附加']);
    assert.deepEqual(books.flatMap(b=>b.entries.map(e=>e.data.content)),['本卡剧情','附加剧情']);
    assert.equal(ui.requests.length,0);
    ui.ctx.loadWorldInfo=async()=>null;
    await assert.rejects(ui.memberScanBooks);
    assert.equal(ui.requests.length,0);
});

test('preview respects unchecked sources, isolated chats and history limits and sends only the preview on consent',async t=>{
    const ui=setup(t);
    ui.ctx.chat=[...Array.from({length:14},(_,i)=>({mes:'楼层'+i})), {mes:'丢弃前缀'+'好'.repeat(1200)},
        {is_system:true,mes:'系统'}, {mes:'写回',extra:{pocket_phone_import:true}}, {mes:'备注',extra:{type:'comment'}}];
    const plan=ui.roomPicker([],()=> '出游群').preview({world:[{keys:['林川'],content:'林川和小满'}]});
    const body=JSON.parse(plan.messages[1].content);
    assert.equal(plan.model,'test');
    assert.equal(plan.historyCount,12);
    assert.equal(body.description,'一名修琴师');
    assert.equal(body.scenario,'主线剧情');
    assert.ok(body.history.startsWith('楼层3\n'));
    assert.doesNotMatch(body.history,/丢弃前缀|系统|写回|备注/);
    assert.equal(body.world[0].content,'林川和小满');
    const noCard=ui.memberScanPlan(true,'出游群',{persona:false,recent:false});
    assert.deepEqual(JSON.parse(noCard.messages[1].content),{user:'用户甲',scene:'出游群'});
    const separate=ui.memberScanPlan(false,'新群');
    assert.doesNotMatch(separate.messages[1].content,/history|scenario|主线剧情|world/);
    assert.equal(ui.requests.length,0);
    ui.ctx.reply='[{"name":"林川"}]';
    assert.equal(await ui.identifyGroupMembers(new AbortController().signal,plan),ui.ctx.reply);
    assert.equal(ui.requests.length,1);
    assert.deepEqual(ui.requests[0].messages,plan.messages);
    assert.equal(ui.requests[0].model,plan.model);
});

test('avatar opens a silent private chat and reuses the same contact without copying the group remark',async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    source.messages.length=0;
    const m=source.group.members[0];
    m.remark='我的本地备注';
    m.language='ja';
    m.aliases=['小林'];
    await ui.openPeerRoom(source,[m]);
    const peer=ui.currentRecord();
    assert.ok(peer.direct);
    assert.equal(peer.group.members[0].profileId,m.profileId);
    assert.equal(peer.group.members[0].language,'ja');
    assert.equal(peer.group.members[0].remark,undefined);
    assert.deepEqual(peer.sessionSources,[source.id]);
    assert.deepEqual(peer.messages,[]);
    ui.switchToThread(source);
    await ui.openPeerRoom(source,[m]);
    assert.equal(ui.currentRecord(),peer);
    assert.equal(threads.length,2);
    assert.equal(ui.requests.length,0);
});

test('window removal preserves children, clears dangling links and does not flush pending messages',t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    const peer={id:'d',direct:true,group:{members:[source.group.members[0]],summary:'保留摘要'},
        mainChatId:'main-a',listParentId:source.id,sessionSources:[source.id,'keep'],messages:[{role:'char',text:'保留私聊'}]};
    threads.push(peer);
    const bag=ui.settings.threadStore[key];
    bag.homeRoomId=bag.homeRootId=source.id;
    const chat=structuredClone(ui.ctx.chat);
    assert.equal(ui.removeWindow(source),true);
    assert.equal(ui.removeWindow(source),false);
    assert.equal(ui.currentRecord(),undefined);
    assert.equal(bag.homeRoomId,undefined);
    assert.equal(bag.homeRootId,undefined);
    assert.deepEqual(threads,[peer]);
    assert.equal(peer.listParentId,undefined);
    assert.deepEqual(peer.sessionSources,['keep']);
    assert.equal(peer.messages[0].text,'保留私聊');
    assert.equal(peer.group.summary,'保留摘要');
    assert.deepEqual(ui.ctx.chat,chat);
    assert.equal(ui.ctx.saveChat.mock.callCount(),0);
    assert.equal(ui.requests.length,0);
});

test('deleting a single side window never deletes a second delivery or crosses persona boundaries',t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    const child={id:'d',mainChatId:'main-a',direct:true,ownerPersona:'name:不同用户',group:{members:[]},messages:[]};
    threads.push(child);
    source.messages[0].socialChild=[{id:'d',origin:'private'},{id:'watch',origin:'other'}];
    assert.equal(ui.removeWindow(child),false);
    child.ownerPersona=ui.sharedPersona();
    assert.equal(ui.removeWindow(child),true);
    assert.equal(ui.currentRecord(),source);
    assert.deepEqual(source.messages[0].socialChild,{id:'watch',origin:'other'});
});

test('deleting the last linked phone window removes only its local summary and leaves main floors untouched',t=>{
    const ui=setup(t);
    const main=ui.currentRecord();
    main.messages.push({role:'char',text:'仅在手机'});
    ui.setPhoneMemorySummary('旧窗口摘要');
    const ov=ui.settings.characterOverrides[key];
    ov.memoryByChat.other='其他摘要';
    ov.importStateByChat={'main-a':{lastMsgTs:2},other:{lastMsgTs:3}};
    const before=structuredClone(ui.ctx.chat);
    assert.ok(ui.removeWindow(main));
    assert.deepEqual(ov.memoryByChat,{other:'其他摘要'});
    assert.deepEqual(ov.importStateByChat,{other:{lastMsgTs:3}});
    assert.deepEqual(ui.ctx.chat,before);
    ui.loadThread({connect:true});
    assert.notEqual(ui.currentRecord().id,main.id);
    assert.ok(ui.currentRecord().separateMain);
    assert.equal(ui.getPhoneMemorySummary(),'');
    assert.deepEqual(ui.currentRecord().messages,[]);
});

async function linkedPrivateVisit(t) {
    const {ui,source,threads}=activeSocialGroup(t);
    source.messages.length=0;
    ui.ctx.getTokenCountAsync=async text=>text.length;
    const add=(text,ts,extra={})=>{
        const m={role:'user',text,ts,...extra};
        ui.stampSharedExperience(ui.currentRecord(),m);
        ui.currentRecord().messages.push(m);
        ui.persistThread();
        return m;
    };
    add('出发前集合',21,{role:'char',speaker:'林川',speakerId:'a'});
    const go=async rec=>{
        await ui.resumeWindow(rec);
        assert.equal(ui.currentRecord(),rec);
    };
    await ui.openPeerRoom(source,[source.group.members[0]]);
    const dm=ui.currentRecord();
    assert.ok(dm.direct);
    assert.equal(ui.ctx.chat.length,1);
    assert.equal(ui.ctx.saveChat.mock.callCount(),0);
    return {ui,source,dm,threads,go,add};
}

test('return to group retains role-only private context before and after a single chronological flush',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    add('小门等你',22,{role:'char',speaker:'林川',speakerId:'a',socialOrigin:'a',heart:'不给看想法'});
    add('带上票',23,{role:'voice',speaker:'林川',speakerId:'a',socialOrigin:'b',thinking:'不给看推理'});
    add('我答应了',24);
    add('未接电话提示',25,{role:'char',callId:'missed1',status:'missed'});
    await go(source);
    assert.equal(ui.ctx.saveChat.mock.callCount(),0);
    assert.equal(ui.ctx.chat.length,1);
    const check=async()=>{
        const data=ui.phoneDataForTurn('等多久',source.messages.length);
        const publicData=JSON.stringify([data.mainHistory,data.scanHistory,data.sharedMemory,data.phoneHistory,data.phoneMemory,data.smsTail]);
        assert.doesNotMatch(publicData,/小门等你|我答应了|带上票|未接电话提示/);
        const sent=await ui.build('等多久');
        const text=sent.map(m=>m.content).join('\n');
        assert.equal(text.split('出发前集合').length,2);
        assert.equal(text.split('小门等你').length,2);
        assert.match(text,/仅林川与用户甲知情的私聊[\s\S]*小满未参与[\s\S]*小门等你[\s\S]*带上票[\s\S]*我答应了[\s\S]*未接电话提示[\s\S]*等多久/);
        assert.doesNotMatch(text,/不给看想法|不给看推理|以下回到线下/);
        assert.equal(sent.at(-1).role,'user');
    };
    await check();
    add('群里新进展',26);
    await go(dm);
    assert.equal(ui.ctx.chat.length,1);
    assert.doesNotMatch((await ui.build('私聊新话题')).map(m=>m.content).join('\n'),/出发前集合|群里新进展/);
    await go(source);
    assert.equal(ui.ctx.chat.length,1);
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
    assert.equal(ui.ctx.saveChat.mock.callCount(),1);
    const floor=ui.ctx.chat[1];
    assert.equal(floor.mes.match(/<phone>/g).length,1);
    assert.equal(floor.mes.match(/以下回到线下/g).length,1);
    assert.match(floor.mes,/出发前集合[\s\S]*仅双方知情[\s\S]*小门等你[\s\S]*我答应了[\s\S]*群里新进展/);
    const rows=Branches.Archive.timelineRows(floor);
    assert.deepEqual(rows.map(r=>r.extra.pocket_phone_thread),[source.id,dm.id,source.id]);
    assert.deepEqual(rows.map(r=>r.extra.pocket_phone_count),[1,4,1]);
    assert.match(rows[1].mes,/仅双方知情[\s\S]*小门等你[\s\S]*我答应了/);
    assert.doesNotMatch(rows[0].mes+rows[2].mes,/小门等你|我答应了/);
    assert.equal(ui.currentRecord(),source);
    await check();
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
    assert.equal(ui.requests.length,0);
});

test('same-time interleaving and interrupted exit retry stay ordered without duplicate delivery',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    add('第二段',21);
    await go(source);
    add('第三段',21);
    await go(dm);
    add('第四段',21);
    ui.ctx.saveChat.mock.mockImplementationOnce(async()=>false);
    assert.equal(await ui.flushPhoneQueue(),false);
    assert.equal(ui.ctx.chat.length,2);
    assert.ok([source,dm].every(rec=>rec.messages.every(m=>m.ppQueued && !m.ppFloor)));
    assert.equal(ui.currentRecord(),dm);
    const retry=setup(t,structuredClone(ui.settings));
    retry.ctx.chat=structuredClone(ui.ctx.chat);
    assert.equal(await retry.flushPhoneQueue(),true);
    const rows=Branches.Archive.timelineRows(retry.ctx.chat[1]);
    assert.deepEqual(rows.map(r=>r.extra.pocket_phone_thread),[source.id,dm.id,source.id,dm.id]);
    assert.deepEqual(rows.map(r=>r.mes.split('<phone>\n')[1].split('\n')[0].split(': ').at(-1)),['出发前集合','第二段','第三段','第四段']);
    assert.equal(retry.ctx.chat.length,2);
    assert.equal(retry.ctx.saveChat.mock.callCount(),1);
    assert.ok(retry.listCharacterThreads().every(rec=>!rec.pendingReceipt && rec.messages.every(m=>m.ppFloor && !m.ppQueued)));
});

test('personal snippets stay scoped to the original group, member, persona, host and visible messages',async t=>{
    const {ui,source,dm,threads,add,go}=await linkedPrivateVisit(t);
    const line=add('旧约定密语',25);
    add('撤回不能看',26,{recall:'hidden'});
    add('待核对不能看',27,{socialReview:true});
    add('未读不能看',28,{role:'char',socialOrigin:'新来信'});
    dm.unreadCount=1;
    await go(source);
    const read=()=>ui.phoneDataForTurn('下一条',ui.currentRecord().messages.length).memberMemories.join('\n');
    assert.match(read(),/旧约定密语/);
    assert.doesNotMatch(read(),/不能看/);
    const initial=ui.phoneDataForTurn('下一条',source.messages.length);
    dm.rememberPrivate=false;
    assert.equal(read(),'');
    assert.throws(()=>ui.checkSharedExperience({...initial,memberUsed:1}),/记忆已变化/);
    delete dm.rememberPrivate;
    source.rememberPrivate=false;assert.equal(read(),'');delete source.rememberPrivate;
    dm.ownerPersona='name:别人';assert.equal(read(),'');dm.ownerPersona=ui.sharedPersona();
    dm.mainChatId='other';assert.equal(read(),'');dm.mainChatId=source.mainChatId;
    source.group.members[0].profileId='changed';assert.equal(read(),'');source.group.members[0].profileId='a';
    assert.deepEqual(ui.phoneDataForTurn('重生成',0).memberMemories,[]);
    const sibling={...structuredClone(source),id:'sibling',messages:[]};
    threads.push(sibling);
    dm.sessionSources.push(sibling.id);
    await go(sibling);
    assert.equal(read(),'');
    await go(dm);
    ui.markRoomRead();
    add('另一个群的约定',31);
    await go(sibling);
    assert.match(read(),/另一个群的约定/);
    assert.doesNotMatch(read(),/旧约定密语/);
    await go(source);
    assert.match(read(),/旧约定密语/);
    assert.doesNotMatch(read(),/另一个群的约定/);
    delete line.ppPrivate;
    assert.doesNotMatch(read(),/旧约定密语|另一个群的约定/);
    assert.match(read(),/未读不能看/);
});

test('old private rooms with a single parent follow Tavern edits, hidden and removed private floors',async t=>{
    const {ui,source,add,go,dm}=await linkedPrivateVisit(t);
    const m=add('原先私下约定',24);
    delete m.ppPrivate;
    await go(source);
    const read=()=>ui.phoneDataForTurn('下一条',source.messages.length).memberMemories.join('\n');
    assert.match(read(),/原先私下约定/);
    await ui.flushPhoneQueue();
    const row=ui.ctx.chat.find(r=>r.extra?.pocket_phone_thread===dm.id);
    assert.match(read(),/原先私下约定/);
    row.mes=row.mes.replace('原先私下约定','改后的新约定');
    assert.match(read(),/改后的新约定/);
    assert.doesNotMatch(read(),/原先私下约定/);
    row.is_system=true;assert.equal(read(),'');
    row.is_system=false;ui.ctx.chat.splice(ui.ctx.chat.indexOf(row),1);
    assert.equal(read(),'');
});

test('a folded DM keeps its verified summary and 30 original bubbles, never in the public group transcript',async t=>{
    const {ui,source,add,go,dm}=await linkedPrivateVisit(t);
    ui.ctx.getTokenCountAsync=async()=>10001;
    for(let i=1;i<=38;i++)add('单聊第'+i+'句',30+i);
    await go(source);
    assert.equal(ui.summarize.mock.callCount(),0);
    await ui.closePhone();
    assert.equal(ui.summarize.mock.callCount(),1);
    const floor=ui.ctx.chat.find(r=>r.extra?.pocket_phone_thread===dm.id);
    assert.equal(floor.extra.pocket_phone_import_mode,'memory');
    const data=ui.phoneDataForTurn('回来了',1);
    assert.match(data.memberMemories[0],/本段摘要[\s\S]*单聊第9句[\s\S]*单聊第38句/);
    assert.doesNotMatch(data.memberMemories[0],/单聊第8句/);
    assert.doesNotMatch(JSON.stringify(data.mainHistory),/单聊第|本段摘要/);
    assert.equal(data.phoneMemory,'');
    assert.doesNotMatch(JSON.stringify(ui.windowPayload(source)),/单聊第/);
});

test('switches while sync is off stay local and exit from another branch drains only eligible host queues',async t=>{
    const {ui,dm,add,go,source}=await linkedPrivateVisit(t);
    dm.syncMain=false;
    add('仅留本地',24);
    await go(source);
    assert.equal(ui.ctx.chat.length,1);
    const branch=ui.createNewThread({title:'独立',scene:'另一条时间线'});
    branch.messages.push({role:'char',text:'支线内容',ts:25});
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
    assert.match(ui.ctx.chat[1].mes,/出发前集合/);
    assert.doesNotMatch(ui.ctx.chat[1].mes,/仅留本地|支线内容/);
    assert.equal(ui.currentRecord(),branch);
});

test('private excerpt reaches the outbound group turn once and gives way to local history under token pressure',async t=>{
    const {ui,source,add,go}=await linkedPrivateVisit(t);
    add('约好去小门',23);
    await go(source);
    ui.ctx.getTokenCountAsync=async text=>text.includes('约好去小门') ? 9999999 : text.length;
    const reduced=(await ui.build('还差谁')).map(m=>m.content).join('\n');
    assert.match(reduced,/出发前集合/);
    assert.doesNotMatch(reduced,/约好去小门/);
    ui.ctx.getTokenCountAsync=async text=>text.length;
    ui.queueUserMessage({text:'还差谁'});
    ui.ctx.reply='林川：<msg>都齐了。</msg>';
    await ui.generateModelReply(['还差谁']);
    assert.equal(ui.requests.length,1);
    const sent=ui.requests[0].messages.map(m=>m.content).join('\n');
    assert.equal(sent.split('约好去小门').length,2);
    assert.match(sent,/出发前集合[\s\S]*仅林川与用户甲知情[\s\S]*约好去小门[\s\S]*还差谁/);
    assert.equal(ui.ctx.chat.length,1);
    assert.doesNotMatch(JSON.stringify(source.messages),/约好去小门/);
});

test('verified local private segment stays attached to the same 30 originals after writeback without a second summary',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    for(let i=1;i<=38;i++)add('单聊第'+i+'句',30+i);
    await ui.buildArchive(dm,'part');
    assert.equal(ui.summarize.mock.callCount(),1);
    await go(source);
    const excerpt=()=>ui.phoneDataForTurn('回来了',1).memberMemories.join('\n');
    const before=excerpt();
    assert.match(before,/本段摘要[\s\S]*单聊第9句[\s\S]*单聊第38句/);
    assert.doesNotMatch(before,/单聊第8句/);
    await ui.closePhone();
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.equal(excerpt(),before);
    dm.memoryParts[0].enabled=false;
    assert.doesNotMatch(excerpt(),/本段摘要/);
});

test('500 group, 100 private, 15 more group bubbles keep separate thresholds and tails in one host round',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    await go(source);
    for (let i=2;i<=500;i++) add('群消息《'+i+'》',20+i);
    await go(dm);
    for (let i=1;i<=100;i++) add('私下《'+i+'》',520+i,
        i<=3 ? {role:'char',speaker:'林川',speakerId:'a',socialOrigin:'多次来信'+i} : {});
    await go(source);
    for (let i=1;i<=15;i++) add('回来《'+i+'》',620+i);
    ui.ctx.getTokenCountAsync=async text=>text.split('\n').length>30 ? 12000 : 100;
    source.group.memoryPrompt='群聊整理规则\n{{phoneHistory}}';
    dm.group.memoryPrompt='私聊整理规则\n{{phoneHistory}}';
    ui.summarize.mock.mockImplementation(async prompt=>prompt.includes('群消息《')?'前段群聊摘要':'单独私聊摘要');
    ui.ctx.addOneMessage=t.mock.fn();
    await Promise.all([ui.closePhone(),ui.closePhone(),ui.manual()]);
    assert.equal(ui.ctx.chat.length,2);
    assert.equal(ui.ctx.addOneMessage.mock.callCount(),1);
    assert.equal(ui.ctx.saveChat.mock.callCount(),1);
    assert.equal(ui.summarize.mock.callCount(),2);
    const [groupPrompt,dmPrompt]=ui.summarize.mock.calls.map(c=>c.arguments[0]);
    assert.match(groupPrompt,/^群聊整理规则/);
    assert.match(dmPrompt,/^私聊整理规则/);
    assert.match(groupPrompt,/出发前集合[\s\S]*群消息《470》/);
    assert.doesNotMatch(groupPrompt,/群消息《471》|私下《|回来《/);
    assert.match(dmPrompt,/私下《1》[\s\S]*私下《70》/);
    assert.doesNotMatch(dmPrompt,/群消息《|前段群聊摘要|私下《71》|回来《/);
    const floor=ui.ctx.chat[1];
    assert.equal(floor.extra.pocket_phone_count,615);
    assert.deepEqual(floor.extra.pocket_phone_segments.map(s=>[s.thread,s.count,s.prefix]),
        [[source.id,500,470],[dm.id,100,70],[source.id,15,0]]);
    assert.match(floor.mes,/前段群聊摘要[\s\S]*群消息《471》[\s\S]*群消息《500》[\s\S]*单独私聊摘要[\s\S]*私下《71》[\s\S]*私下《100》[\s\S]*回来《1》[\s\S]*回来《15》/);
    for (const [pattern,count] of [[/群消息《/g,30],[/私下《/g,30],[/回来《/g,15]]) assert.equal(floor.mes.match(pattern).length,count);
    assert.equal(source.group.summary,'前段群聊摘要');
    assert.equal(source.group.importState.lastMsgTs,635);
    assert.equal(dm.group.summary,'单独私聊摘要');
    assert.equal(dm.group.importState.lastMsgTs,620);
    const reload=setup(t,structuredClone(ui.settings));
    reload.ctx.chat=structuredClone(ui.ctx.chat);
    const [group,peer]=reload.settings.threadStore[key].threads;
    const read=rec=>{
        reload.switchToThread(rec);
        return reload.phoneDataForTurn('接着说',rec.messages.length).mainHistory.map(m=>m.mes).join('\n');
    };
    assert.match(read(group),/前段群聊摘要[\s\S]*群消息《471》[\s\S]*回来《15》/);
    assert.doesNotMatch(read(group),/单独私聊摘要|私下《/);
    assert.match(read(peer),/单独私聊摘要[\s\S]*私下《71》/);
    assert.doesNotMatch(read(peer),/群消息《|回来《|前段群聊摘要/);
    assert.doesNotMatch(JSON.stringify(reload.windowPayload(peer)),/群消息《|回来《|前段群聊摘要/);
    await reload.closePhone();
    assert.equal(reload.ctx.chat.length,2);
    assert.equal(reload.ctx.saveChat.mock.callCount(),0);
});

test('peer-only turns compress independently between DM and group visits and keep the actual participants',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    add('只给林川的私信',22);
    await go(source);
    await ui.openPeerRoom(source,source.group.members);
    const pair=ui.currentRecord();
    assert.ok(pair.spectator && ui.phoneSyncAllowed(pair));
    pair.group.memoryPrompt='角色互聊整理规则\n{{phoneHistory}}';
    for (let i=1;i<=39;i++) add('两人密语《'+i+'》',22+i,{role:'char',speaker:'小满',speakerId:'b'});
    pair.group.members.push({name:'刚加入',profileId:'c',manual:true,aliases:[]});
    add('三人商量',62,{role:'char',speaker:'林川',speakerId:'a'});
    await go(source);
    add('回群说晚安',63);
    ui.ctx.getTokenCountAsync=async text=>text.includes('两人密语') ? 11000 : 5;
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
    const row=ui.ctx.chat[1];
    assert.deepEqual(row.extra.pocket_phone_segments.map(s=>[s.thread,s.count,s.prefix]),
        [[source.id,1,0],[dm.id,1,0],[pair.id,39,9],[pair.id,1,0],[source.id,1,0]]);
    assert.match(row.mes,/只给林川的私信[\s\S]*【线上互聊 · 林川、小满】[\s\S]*本段摘要[\s\S]*两人密语《10》[\s\S]*两人密语《39》[\s\S]*【线上互聊 · 林川、小满、刚加入】[\s\S]*三人商量[\s\S]*回群说晚安/);
    assert.equal(row.mes.match(/两人密语/g).length,30);
    assert.equal(ui.summarize.mock.callCount(),1);
    const prompt=ui.summarize.mock.calls[0].arguments[0];
    assert.match(prompt,/^角色互聊整理规则/);
    assert.match(prompt,/小满: 两人密语《9》/);
    assert.match(prompt,/玩家未参与/);
    assert.doesNotMatch(prompt,/两人密语《10》|只给林川的私信|三人商量|回群说晚安/);
    assert.equal(pair.group.summary,'本段摘要');
    assert.equal(dm.group.summary || '','');
    assert.equal(source.group.summary || '','');
});

test('an already sent user bubble in a social DM writes even when no reply arrived, but a draft stays local',async t=>{
    const {ui,dm}=await linkedPrivateVisit(t);
    assert.equal(dm.socialReceive,true);
    dm.draft='还没有发送的草稿';
    ui.queueUserMessage({text:'刚发出的第一句'});
    ui.queueUserMessage({text:'刚发出的第二句'});
    assert.equal(dm.messages.at(-1).pending,true);
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
    assert.match(ui.ctx.chat[1].mes,/出发前集合[\s\S]*刚发出的第一句[\s\S]*刚发出的第二句/);
    assert.doesNotMatch(ui.ctx.chat[1].mes,/还没有发送的草稿/);
    assert.ok(dm.messages.every(m=>m.ppFloor && !m.pending));
});

test('upgrade queues previously eligible unread DMs but keeps old local observer history, branches and later opt-outs private',async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    await ui.generateModelReply(['我想回去']);
    const dm=threads[1];
    const incoming=dm.messages[0];
    delete incoming.ppQueued;
    Object.assign(incoming,{ppOnRead:true,ppLocal:true});
    await ui.openPeerRoom(source,source.group.members);
    const pair=ui.currentRecord();
    pair.syncMain=false;
    pair.messages.push({role:'char',text:'历史仅本地',speaker:'小满',ppLocal:true,ts:15});
    threads.push({...structuredClone(pair),id:'branch',kind:'branch',mainChatId:''});
    const saved=structuredClone(ui.settings);
    delete saved.threadStore[key].socialWritebackMigrated;
    const next=setup(t,saved);
    const [,inbox,observer,branch]=next.settings.threadStore[key].threads;
    assert.equal(next.phoneSyncAllowed(observer),true);
    assert.equal(next.phoneSyncAllowed(branch),false);
    assert.equal(branch.syncMain,false);
    next.ctx.reply='林川：<msg>新互聊写回</msg>';
    await next.generateModelReply([],{observe:true});
    assert.equal(await next.flushPhoneQueue(),true);
    assert.equal(inbox.unreadCount,1);
    assert.equal(inbox.messages[0].ppOnRead,undefined);
    assert.match(next.ctx.chat[1].mes,/新互聊写回/);
    assert.match(next.ctx.chat[1].mes,/还好吗/);
    assert.doesNotMatch(next.ctx.chat[1].mes,/历史仅本地/);
    observer.syncMain=false;
    const again=setup(t,{threadStore:structuredClone(next.settings.threadStore)});
    assert.equal(again.phoneSyncAllowed(again.currentRecord()),false);
});

test('disabled synchronization keeps passive private messages and observer chat local even after reading',async t=>{
    const {ui,source,threads}=activeSocialGroup(t);
    ui.settings.syncMainChat=false;
    ui.ctx.reply='林川：<msg>再见</msg>\n<social><私聊 对象="林川"><msg>私事</msg></私聊>'+
        '<互聊 成员="林川、小满">小满：<msg>只留本地</msg></互聊></social>';
    await ui.generateModelReply(['我想回去']);
    assert.equal(threads.length,3);
    ui.settings.syncMainChat=true;
    for(const rec of threads.slice(1)) {
        assert.ok(rec.messages.every(m=>m.ppLocal && !m.ppQueued));
        ui.switchToThread(rec);
        ui.markRoomRead();
    }
    ui.switchToThread(source);
    assert.equal(await ui.flushPhoneQueue(),true);
    assert.equal(ui.ctx.chat.length,1);
});

test('room totals span short returns while an under-budget peer keeps every original',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    for (let i=1;i<=25;i++) add('私信'+i,21+i);
    await go(source);
    for (let i=1;i<=20;i++) add('群前'+i,46+i);
    await go(dm);
    for (let i=26;i<=45;i++) add('私信'+i,41+i);
    await go(source);
    for (let i=1;i<=20;i++) add('群后'+i,86+i);
    ui.ctx.getTokenCountAsync=async text=>text.includes('群前') && text.includes('群后') ? 10001 : 300;
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
    const row=ui.ctx.chat[1];
    assert.deepEqual(row.extra.pocket_phone_segments.map(s=>s.prefix),[1,0,10,0,0]);
    assert.equal(row.mes.match(/私信\d/g).length,45);
    assert.equal(row.mes.match(/群[前后]\d/g).length,30);
    assert.match(row.mes,/本段摘要[\s\S]*私信25[\s\S]*本段摘要[\s\S]*群前11[\s\S]*私信45[\s\S]*群后20/);
    assert.ok(ui.summarize.mock.calls.every(c=>!c.arguments[0].includes('私信')));
    assert.equal(dm.group.summary || '','');
});

test('compression failure in the second room leaves all rooms pending, with no partial host save',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    for(let i=1;i<=35;i++)add('私聊内容'+i,21+i);
    await go(source);
    for(let i=1;i<=35;i++)add('群里内容'+i,56+i);
    ui.ctx.getTokenCountAsync=async()=>12000;
    ui.summarize.mock.mockImplementationOnce(async()=>{throw Error('offline')},1);
    assert.equal(await ui.flushPhoneQueue(),false);
    assert.equal(ui.ctx.chat.length,1);
    assert.equal(ui.ctx.saveChat.mock.callCount(),0);
    for (const rec of [source,dm]) {
        assert.ok(rec.messages.every(m=>m.ppQueued && !m.ppFloor));
        assert.equal(rec.group.importState.lastMsgTs,0);
        assert.equal(rec.group.summary || '','');
    }
    assert.ok(await ui.flushPhoneQueue());
    assert.equal(ui.ctx.chat.length,2);
    assert.equal(ui.ctx.saveChat.mock.callCount(),1);
    assert.ok([source,dm].every(r=>r.messages.every(m=>m.ppFloor && !m.ppQueued)));
});

test('a merged row follows each host edit and a damaged section boundary cannot leak another room',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    add('只告诉你的事',22);
    await go(source);
    add('公布行程',23);
    await ui.closePhone();
    const row=ui.ctx.chat.at(-1);
    row.mes=row.mes.replace('只告诉你的事','只告诉你的新约定').replace('公布行程','调整了全体行程');
    const read=()=>ui.phoneDataForTurn('下一句',ui.currentRecord().messages.length).mainHistory.map(m=>m.mes).join('\n');
    assert.match(read(),/出发前集合[\s\S]*调整了全体行程/);
    assert.doesNotMatch(read(),/只告诉你/);
    ui.switchToThread(dm);
    assert.match(read(),/只告诉你的新约定/);
    assert.doesNotMatch(read(),/出发前集合|全体行程/);
    row.mes=row.mes.replace(row.extra.pocket_phone_segments[1].head,'');
    assert.doesNotMatch(read(),/出发前集合|全体行程|只告诉你/);
    ui.switchToThread(source);
    assert.doesNotMatch(read(),/出发前集合|全体行程|只告诉你/);
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
});

test('a prepared group summary keeps its entire tail on return, including after a failed host acknowledgement',async t=>{
    const {ui,source,dm,add,go}=await linkedPrivateVisit(t);
    await go(source);
    for (let i=2;i<=50;i++) add('群里第'+i+'句',20+i);
    await go(dm);
    add('单独来信',71,{role:'char',speaker:'林川',socialOrigin:'来源'});
    await go(source);
    for (let i=1;i<=15;i++) add('继续第'+i+'句',71+i);
    ui.ctx.getTokenCountAsync=async()=>12000;
    await ui.buildArchive(source,'part');
    assert.equal(source.memoryParts[0].count,20);
    ui.ctx.getRequestHeaders=()=>({});
    ui.ctx.readBack=[];
    assert.equal(await ui.flushPhoneQueue(),false);
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.ok([source,dm].every(rec=>rec.pendingReceipt && !rec.group.importState.lastMsgTs));
    assert.equal(ui.ctx.chat.length,2);
    assert.deepEqual(ui.ctx.chat[1].extra.pocket_phone_segments.map(p=>p.prefix),[20,0,0]);
    assert.match(ui.ctx.chat[1].mes,/群里第21句[\s\S]*群里第50句[\s\S]*单独来信[\s\S]*继续第15句/);
    ui.ctx.readBack=structuredClone(ui.ctx.chat);
    assert.ok(await ui.flushPhoneQueue());
    assert.equal(ui.ctx.saveChat.mock.callCount(),1);
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.equal(source.group.summary,'本段摘要');
    assert.equal(source.group.importState.lastMsgTs,86);
    assert.equal(dm.group.importState.lastMsgTs,71);
    assert.ok([source,dm].every(rec=>!rec.pendingReceipt && rec.messages.every(m=>m.ppFloor && !m.ppQueued)));
});

test('ordinary chat, two groups and two private contacts share one round, with bounded token counts on frequent switches',async t=>{
    const {ui,source,threads,dm,go,add}=await linkedPrivateVisit(t);
    const other={...structuredClone(source),id:'other',title:'另一群',messages:[]};
    const main={id:'main',mainChatId:source.mainChatId,title:'私聊',messages:[]};
    threads.push(other,main);
    add('私聊甲',22);
    await go(other);
    add('第二群开场',23);
    await ui.openPeerRoom(other,[other.group.members[1]]);
    const peer=ui.currentRecord();
    add('私聊乙',24);
    await go(main);
    add('普通私聊开场',25,{role:'char'});
    for (let i=0;i<40;i++) {
        await go(source);
        add('群聊'+i+'号',26+2*i);
        await go(main);
        add('单聊'+i+'号',27+2*i);
    }
    ui.ctx.getTokenCountAsync=t.mock.fn(async text=>text.length);
    await ui.closePhone();
    assert.equal(ui.ctx.chat.length,2);
    const row=ui.ctx.chat[1];
    assert.equal(row.extra.pocket_phone_segments.length,85);
    assert.equal(ui.ctx.getTokenCountAsync.mock.callCount(),2);
    assert.equal(ui.summarize.mock.callCount(),0);
    assert.deepEqual(row.extra.pocket_phone_segments.slice(0,5).map(p=>p.thread),[source.id,dm.id,other.id,peer.id,main.id]);
    assert.match(row.mes,/出发前集合[\s\S]*林川[\s\S]*私聊甲[\s\S]*第二群开场[\s\S]*小满[\s\S]*私聊乙[\s\S]*小季: 普通私聊开场/);
    const entries=Array.from(row.mes.matchAll(/(群聊|单聊)(\d+)号/g),m=>m[0]);
    assert.deepEqual(entries,Array.from({length:40},(_,i)=>['群聊'+i+'号','单聊'+i+'号']).flat());
    const data=ui.phoneDataForTurn('主私聊',main.messages.length);
    assert.doesNotMatch(JSON.stringify(data.mainHistory),/出发前集合|私聊甲|私聊乙|第二群开场|群聊\d+号/);
});
