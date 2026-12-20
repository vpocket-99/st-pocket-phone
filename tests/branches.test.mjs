import * as Generation from '../generation.js';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../conversation.js';
import * as stickers from '../stickers.js';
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
        chat: [{ mes: '主聊短信', send_date: 10 }], name1: '用户甲', chatCompletionSettings: cfg,
        getCurrentChatId: () => 'main-a', getPresetManager: () => ({ getSelectedPresetName: () => '📱 sample' }),
        getTokenCountAsync: async () => 10001, getChatCompletionModel: () => 'test',
        generate: t.mock.fn(), generateQuietPrompt: t.mock.fn(), saveChat: t.mock.fn(), addOneMessage: noop,
    };
    const summarize = t.mock.fn(async () => '本段摘要');
    const requests = [];
    const deps = { ...rules, ...stickers, Branches, Generation, promptManager, user_avatar: '',
        power_user: { persona_description: '在读研究生' }, document: doc, window: doc, getContext: () => ctx,
        saveSettings: noop, saveSettingsDebounced: noop, showHomeClock: noop,
        toastr: { success: noop, info: noop, warning: noop, error: noop },
        console: { info: noop, warn: noop, error: noop }, summarize, getStringHash: () => 0,
        extension_settings: { 'st-pocket-phone': saved }, eventSource: { emit: noop }, event_types: {},
        createGenerationParameters: async (_, model, type, messages) => ({ generate_data: { messages } }),
        fetch: async (url, options) => {
            requests.push(JSON.parse(options.body));
            if (ctx.saveFile) return ctx.saveFile(url, requests.at(-1));
            if (ctx.down) throw Error('offline');
            return new Response(JSON.stringify({ choices: [{ message: { content: '<msg>支线回复</msg>' } }] }));
        },
    };
    const api = new Function(...Object.keys(deps),
        source.slice(source.indexOf('const MODULE_NAME'), source.indexOf('jQuery(async () => {')) + `
        phoneSessionActive = true;
        Object.assign(getSettings(), { phonePresetName: '📱 sample', apiModel: 'test', apiKey: 'dummy', apiUrl: 'https://example.invalid' });
        showView = screen => { field('pocket-phone-root').dataset.screen = screen; };
        renderMessages = applyChatBackground = exitPhonePresetSession = stopPhoneOverlayGuard = unmountStPresetUi = () => {};
        generateViaMemoryModel = summarize;
        mainChatExists = (ctx, id) => ctx.files?.includes(id);
        restorePhonePresetWithRetry = () => {};
        loadThread();
        return { connectBranchOffline, orderSmsInPrompt, currentBranch, onChatContextChanged, loadThread, openCharacterConversation, resumeWindow, deleteBubbleAt, createNewThread, currentRecord, switchToThread, persistThread,
            listCharacterThreads, phoneDataForTurn, generateModelReply, rerollBubbleAt, clearReplyFailures, compressBranch, prepareThreadChange,
            setPhoneMemorySummary, getPhoneMemorySummary, closePhone, mainChatPositions,
            manual: () => importPhoneThreadToMainChat({ force: true }), settings: getSettings() };`
    )(...Object.values(deps));
    return { ...api, ctx, cfg, summarize, requests, root, doc };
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
        assert.match(text, /置顶约定\s+【短信长期记忆】\n段落一/);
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
        if (mode === 'edited') assert.deepEqual(messages.at(-1), {role:'user', content:'提醒 雨天带伞'});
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
        assert.equal(row.enabled, rec === filled);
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

test('leaving a linked visit writes its SMS once without exporting its pinned notes or any later branch', async t => {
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
    rounds(rec, 1, 7);
    await Promise.all([ui.compressBranch(rec), ui.compressBranch(rec)]);
    assert.equal(ui.summarize.mock.callCount(), 1);
    assert.equal(rec.segments.length, 1);
    assert.equal(rec.messages.filter(m => m.archivedIn).length, 4);
    assert.doesNotMatch(ui.summarize.mock.calls[0].arguments[0], /第3轮|置顶不参与/);
    const reloaded = setup(t, structuredClone(ui.settings));
    const next = reloaded.currentRecord();
    next.segments[0].text = '前段手改';
    rounds(next, 8, 9);
    await reloaded.compressBranch(next, true);
    assert.equal(next.segments.length, 2);
    assert.match(reloaded.summarize.mock.calls[0].arguments[0], /第3轮[\s\S]*第4轮/);
    assert.doesNotMatch(reloaded.summarize.mock.calls[0].arguments[0], /第1轮|第2轮|第5轮|前段手改|置顶不参与/);
    const data = reloaded.phoneDataForTurn('新消息', next.messages.length);
    assert.equal(data.phonePinnedMemory, '置顶不参与压缩');
    assert.equal(data.phoneMemory, '前段手改\n\n本段摘要');
    assert.doesNotMatch(data.phoneHistory, /第[1234]轮/);
    assert.match(data.phoneHistory, /第5轮[\s\S]*第9轮/);
    assert.equal(next.messages.length, 18);
    assert.doesNotMatch(reloaded.phoneDataForTurn('重来', 2).phoneMemory, /前段手改|本段摘要/);
    await reloaded.compressBranch(next);
    assert.equal(next.segments.length, 2);
});

test('cancelled, stale and failed compressions never mark messages or change another window', async t => {
    const ui = setup(t);
    const rec = ui.createNewThread({ title: '甲' });
    rounds(rec, 1, 6);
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

test('a greeting is not an exchange, deleted source messages pause just their own summary', async t => {
    const ui = setup(t);
    const rec = ui.createNewThread(withGreeting(0));
    rounds(rec, 1, 5);
    await ui.compressBranch(rec, true);
    assert.equal(ui.summarize.mock.callCount(), 0);
    rounds(rec, 6, 6);
    await ui.compressBranch(rec, true);
    rounds(rec, 7, 7);
    await ui.compressBranch(rec, true);
    assert.equal(rec.segments.length, 2);
    rec.segments[0].text = '原文待核对';
    ui.deleteBubbleAt(1);
    assert.equal(rec.segments[0].review, true);
    assert.equal(rec.segments[0].enabled, false);
    assert.equal(ui.phoneDataForTurn('继续', rec.messages.length).phoneMemory, '本段摘要');
});

function offlineFixture(t) {
    const ui = setup(t);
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
    const rendered = rows => ui.orderSmsInPrompt(rows,data()).map(x=>x.content).join('\n');
    for (const rows of [[], [{role:'system',content:'[背景] '+scene}]]) {
        assert.equal(rendered(rows).split(scene).length,2);
    }
    ui.ctx.chatMetadata.scenario = '新背景';
    assert.match(rendered([]),/新背景/);
    ui.ctx.chatMetadata.scenario = '';
    assert.equal(rendered([]),'');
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
