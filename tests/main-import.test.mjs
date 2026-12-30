// Exercise the real exit and import code with an isolated Tavern chat.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as rules from '../conversation.js';
import * as Branches from '../branches.js';

const src = readFileSync(new URL('../index.js',import.meta.url),'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const wrapper = body => `[Note: The following dialogue occurred as an online phone conversation between Alex and Lin.]
<phone>
${body}
</phone>
[Note: The following new dialogue takes place offline in real life between Alex and Lin.]`;

function setup(t, chat=[], settings={}) {
    const root = {classList:{remove(){}},inert:false};
    const btn = {};
    const doc = {
        body:root,addEventListener(){},querySelector:()=>null,
        getElementById:id=>id==='pocket-phone-root'?root:id==='pp-memory-import-main'?btn:null,
    };
    const ctx = {
        chat, name1:'Lin', characterId:0, characters:[{avatar:'a.png',name:'Alex'}],
        getCurrentChatId:()=> 'A', addOneMessage:t.mock.fn(), saveChat:t.mock.fn(async()=>{}),
        getTokenCountAsync:t.mock.fn(async()=>20),
    };
    const emit=t.mock.fn(async()=>{});
    const deps = { Branches, ...rules, document:doc,window:doc, user_avatar:'',power_user:{},getContext:()=>ctx,
        saveSettings(){},saveSettingsDebounced(){},extension_settings:{'st-pocket-phone':settings},
        eventSource:{emit},event_types:{MESSAGE_RECEIVED:'receive',CHARACTER_MESSAGE_RENDERED:'render'},
        showHomeClock(){},console:{warn(){},error(){}},toastr:{info(){},error(){},success(){}},
        summarize:t.mock.fn(async()=>'摘要'),
    };
    const api=new Function(...Object.keys(deps),
        src.slice(src.indexOf('const MODULE_NAME'),src.indexOf('jQuery(async () => {'))+`
        syncMemoryPage = stopPhoneOverlayGuard = exitPhonePresetSession = () => {};
        compressPhoneTranscript = summarize;
        loadThread();
        return {thread:activeThread, visit:()=>{phoneVisits=new WeakMap();beginPhoneVisit(activeThread);}, batch:phoneBatch,
            summary:getPhoneMemorySummary, setMemory:setPhoneMemorySummary, state:getPhoneImportState(),
            close:closePhone, auto:()=>importPhoneThreadToMainChat({auto:true}),
            manual:()=>importPhoneThreadToMainChat({force:true})};
    `)(...Object.values(deps));
    return {...api, ctx, chat, root, btn, emit, settings, doc, summarize:deps.summarize};
}

test('exit paints a live status before processing, locks controls and recovers after a failed save',async t=>{
    const ui=setup(t);
    const overlay={hidden:true}, step={}, device={inert:false}, frames=[];
    const find=ui.doc.getElementById;
    ui.doc.getElementById=id=>id==='pp-writeback'?overlay:id==='pp-writeback-step'?step:find(id);
    ui.doc.requestAnimationFrame=fn=>frames.push(fn);
    ui.doc.confirm=t.mock.fn(()=>false);
    ui.root.querySelector=()=>device;
    const done=Promise.withResolvers(), save=Promise.withResolvers();
    ui.summarize.mock.mockImplementationOnce(()=>done.promise);
    ui.ctx.getTokenCountAsync.mock.mockImplementation(async()=>12000);
    ui.ctx.saveChat.mock.mockImplementationOnce(()=>save.promise);
    rounds(ui,7);
    const first=ui.close();
    assert.equal(overlay.hidden,false);
    assert.match(step.textContent,/整理/);
    assert.equal(device.inert,true);
    await ui.close();
    await flush();
    assert.equal(ui.ctx.getTokenCountAsync.mock.callCount(),0);
    frames.shift()();
    frames.shift()();
    await flush();
    assert.match(step.textContent,/压缩/);
    done.resolve('这次的摘要');
    await flush();
    assert.match(step.textContent,/保存/);
    assert.equal(ui.chat.length,1);
    save.resolve(false);
    await first;
    assert.equal(ui.doc.confirm.mock.callCount(),1);
    assert.equal(overlay.hidden,true);
    assert.equal(device.inert,false);
    assert.equal(ui.state.lastMsgTs,0);
    delete ui.doc.requestAnimationFrame;
    await ui.close();
    assert.equal(ui.chat.length,1);
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.equal(ui.state.lastMsgTs,35);
    assert.equal(overlay.hidden,true);
    assert.equal(device.inert,false);
});

test('closing repeatedly while counting tokens or saving emits and writes exactly one wrapped phone round',async t=>{
    const ui=setup(t);
    const tokens=Promise.withResolvers(), saving=Promise.withResolvers();
    ui.ctx.getTokenCountAsync.mock.mockImplementation(()=>tokens.promise);
    ui.ctx.saveChat.mock.mockImplementation(()=>saving.promise);
    ui.thread.push({role:'user',text:'你好',ts:1},{role:'meta',text:'skip'},{role:'char',text:'在呢',ts:2});
    const first=ui.close();
    const overlap=[ui.close(),ui.manual(),ui.auto()];
    await flush();
    assert.equal(ui.root.inert,true);
    assert.equal(ui.btn.disabled,true);
    assert.equal(ui.ctx.getTokenCountAsync.mock.callCount(),1);
    tokens.resolve(15);
    await flush();
    overlap.push(ui.close(),ui.auto(),ui.manual());
    assert.equal(ui.chat.length,1);
    assert.equal(ui.chat[0].mes,wrapper('Lin: 你好\nAlex: 在呢'));
    assert.equal(ui.state.lastMsgTs,0);
    saving.resolve();
    await Promise.all([first,...overlap]);
    await ui.close();
    assert.equal(ui.state.lastMsgTs,2);
    assert.equal(ui.root.inert,false);
    assert.equal(ui.btn.disabled,false);
    assert.equal(ui.chat.length,1);
    assert.equal(ui.ctx.saveChat.mock.callCount(),1);
    assert.equal(ui.ctx.addOneMessage.mock.callCount(),1);
    assert.deepEqual(ui.emit.mock.calls.map(c=>c.arguments[0]),['receive','render']);
});

test('a late render listener throwing never triggers a second render, failed saves retry in place',async t=>{
    const ui=setup(t);
    ui.thread.push({role:'user',text:'a',ts:1});
    ui.emit.mock.mockImplementation(async type=>{if(type==='render')throw Error('test');});
    ui.ctx.saveChat.mock.mockImplementationOnce(async()=>{throw Error('save failed');});
    assert.equal((await ui.auto()).ok,false);
    assert.equal(ui.state.lastMsgTs,0);
    assert.equal(ui.chat.length,1);
    assert.equal(ui.btn.disabled,false);
    assert.equal((await ui.auto()).ok,true);
    assert.equal(ui.ctx.saveChat.mock.callCount(),2);
    assert.equal(ui.ctx.addOneMessage.mock.callCount(),1);
    assert.equal(ui.chat.length,1);
    assert.equal(ui.emit.mock.callCount(),2);
});

test('recover saved import after reload when settings lag, preserve genuinely new identical messages',async t=>{
    const ui=setup(t);
    ui.thread.push({role:'user',text:'好',ts:20});
    const stale=structuredClone(ui.settings);
    await ui.auto();
    const reloaded=setup(t,structuredClone(ui.chat),stale);
    await reloaded.auto();
    assert.equal(reloaded.chat.length,1);
    assert.equal(reloaded.state.lastMsgTs,20);
    reloaded.thread.push({role:'user',text:'好',ts:30});
    await reloaded.auto();
    assert.equal(reloaded.chat.length,2);
    assert.equal(reloaded.chat[1].mes,wrapper('Lin: 好'));
    assert.equal(reloaded.chat[1].extra.pocket_phone_until,30);
});

test('recognize old bare phone tags and ignore unrelated messages',async t=>{
    const old={extra:{pocket_phone_import:true,pocket_phone_import_mode:'raw'},send_date:50,mes:'<phone>\nLin: 你好\n</phone>'};
    const ui=setup(t,[old,{mes:'ordinary message'}]);
    ui.thread.push({role:'user',text:'你好',ts:10});
    await ui.close();
    assert.equal(ui.chat.length,2);
    ui.thread.push({role:'char',text:'早安',ts:100});
    await ui.close();
    assert.equal(ui.chat[2].mes,wrapper('Alex: 早安'));
});

function rounds(ui, n, label='') {
    for (let i=1; i<=n; i++) {
        const add = (role, text) => ui.thread.push({role, text:label+text, ts:ui.thread.length+1,
            ...(role==='user'?{}:{replyGroupId:label+'reply'+i})});
        add('user','U'+i+'a');
        add('user','U'+i+'b');
        add('char','A'+i+'a');
        add('voice','A'+i+'b');
        add('sticker','A'+i+'c');
    }
}

test('the current visit alone triggers summary and keeps exactly 30 bubbles including pending originals',async t=>{
    const ui=setup(t);
    rounds(ui,8,'old');
    ui.setMemory('old long-term memory');
    ui.visit();
    rounds(ui,7);
    ui.thread.push({role:'user',text:'pending',pending:true,ts:76});
    ui.thread.push({role:'meta',text:'error'});
    ui.ctx.getTokenCountAsync.mock.mockImplementation(async()=>10001);
    await Promise.all([ui.auto(),ui.auto(),ui.close()]);
    const counted=ui.ctx.getTokenCountAsync.mock.calls[0].arguments[0];
    assert.doesNotMatch(counted,/old|error|Lin:|Alex:|phoneMemory/);
    assert.match(counted,/U1a[\s\S]*A7c[\s\S]*pending/);
    assert.equal(ui.summarize.mock.callCount(),1);
    const prompt=ui.summarize.mock.calls[0].arguments[0];
    assert.match(prompt,/U1a[\s\S]+U2a/);
    assert.doesNotMatch(prompt,/old|U2b|pending/);
    const body=ui.chat[0].mes;
    assert.match(body,/<phone>\n【短信摘要】\n摘要\n\n【最近短信原文】\nLin: U2b/);
    assert.doesNotMatch(body,/old|U2a/);
    assert.equal(body.match(/(?:Lin|Alex): /g).length,30);
    assert.match(body,/A7c\nLin: pending\n<\/phone>/);
    assert.equal(ui.summary(),'摘要');
    assert.equal(ui.state.lastMsgTs,76);
    await ui.close();
    assert.equal(ui.chat.length,1);
    ui.visit();
    rounds(ui,7,'second');
    await ui.auto();
    assert.equal(ui.summarize.mock.callCount(),2);
    assert.equal(ui.chat.length,2);
    assert.match(ui.chat[1].mes,/secondU2a/);
    assert.doesNotMatch(ui.chat[1].mes,/pending/);
    assert.equal(ui.ctx.getTokenCountAsync.mock.calls.at(-1).arguments[0].includes('pending'),false);
});

test('at the threshold write raw, ignore translations, and never discard new messages after a saved summary',async t=>{
    const ui=setup(t);
    ui.setMemory('已有摘要');
    ui.settings.memoryTokenLimit=1500;
    ui.visit();
    rounds(ui,6);
    ui.thread.at(-3).text+=' <i18n>重复译文</i18n>';
    ui.ctx.getTokenCountAsync.mock.mockImplementation(async()=>1500);
    assert.equal((await ui.auto()).mode,'raw');
    assert.doesNotMatch(ui.ctx.getTokenCountAsync.mock.calls[0].arguments[0],/重复译文/);
    assert.match(ui.chat[0].mes,/U1a[\s\S]*A6c/);
    ui.thread.push({role:'user',text:'又来一条',ts:31});
    await ui.auto();
    assert.equal(ui.ctx.getTokenCountAsync.mock.calls.at(-1).arguments[0],'又来一条');
    assert.equal(ui.chat[1].mes,wrapper('Lin: 又来一条'));
    assert.equal(ui.summarize.mock.callCount(),0);
});

test('30 or fewer bubbles stay raw even when over budget and on old threads without reply IDs',async t=>{
    const ui=setup(t);
    ui.ctx.getTokenCountAsync.mock.mockImplementation(async()=>999999);
    rounds(ui,6);
    ui.thread.forEach(m=>delete m.replyGroupId);
    assert.equal((await ui.auto()).mode,'raw');
    assert.equal(ui.summarize.mock.callCount(),0);
    assert.equal(ui.chat[0].mes.match(/(?:Lin|Alex): /g).length,30);
    ui.setMemory('更新摘要');
    await ui.manual();
    await ui.close();
    assert.equal(ui.chat.length,2);
    assert.equal(ui.chat[1].mes,wrapper('更新摘要'));
});

test('failed summary save retries in place and commits only after a successful save',async t=>{
    const ui=setup(t); ui.visit(); rounds(ui,7);
    ui.ctx.getTokenCountAsync.mock.mockImplementation(async()=>10001);
    ui.ctx.saveChat.mock.mockImplementationOnce(async()=>{throw Error('failed');});
    assert.equal((await ui.auto()).ok,false);
    assert.equal(ui.summary(),'');
    assert.equal(ui.state.lastMsgTs,0);
    assert.equal((await ui.auto()).skipped,true);
    assert.equal(ui.summary(),'摘要');
    assert.equal(ui.chat.length,1);
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.equal(ui.ctx.saveChat.mock.callCount(),2);
});

test('a chat switch during compression cannot insert into the newly selected chat',async t=>{
    const ui=setup(t);
    const summary=Promise.withResolvers();
    ui.ctx.getTokenCountAsync.mock.mockImplementation(async()=>999999);
    ui.summarize.mock.mockImplementation(()=>summary.promise);
    rounds(ui,7);
    const task=ui.auto();
    await flush();
    ui.ctx.getCurrentChatId=()=> 'B';
    summary.resolve('记忆');
    assert.equal((await task).reason,'changed');
    assert.equal(ui.chat.length,0);
    assert.equal(ui.state.lastMsgTs,0);
    assert.equal(ui.ctx.saveChat.mock.callCount(),0);
});

test('main-chat imports do not reveal character recalls or hidden user texts, late recalls keep their original context', async t => {
    const ui = setup(t);
    ui.thread.push(
        {role:'user',text:'藏起的内容',recall:'hidden',ts:1},
        {role:'user',text:'已经看到',recall:'seen',ts:2},
        {role:'user',text:'只改界面',recall:'local',ts:3},
        {role:'char',text:'点击才显示',recall:'char',ts:4},
    );
    assert.doesNotMatch(ui.batch().tokenText,/藏起的内容|点击才显示/);
    await ui.manual();
    assert.equal(ui.chat[0].mes, wrapper('Lin: 用户撤回了一条消息\nLin: 用户撤回了一条消息：已经看到\nLin: 只改界面\nAlex: [撤回了一条消息]'));
});

test('connected call history writes once, keeps 30 spoken bubbles and excludes internal notes', async t=>{
    const ui=setup(t);
    const callId='call-abc';
    ui.thread.push({role:'char',callId,callStart:true,text:'[对方来电，用户接听]',ts:1});
    for (let i=1;i<=17;i++) ui.thread.push({role:'user',text:'问'+i,ts:2*i,callId},
        {role:'char',replyGroupId:'r'+i,text:'答'+i+'<i18n>翻译</i18n>',heart:'秘密',thinking:'解读',ts:2*i+1,callId});
    ui.thread.push({role:'char',callId,status:'ended',text:'[通话结束 02:36]',ts:36});
    const batch=ui.batch();
    assert.match(batch.prefix,/答2/);
    assert.doesNotMatch(batch.prefix,/问3/);
    assert.match(batch.tail,/问3[\s\S]*答17[\s\S]*通话结束/);
    await ui.close();
    await ui.close();
    assert.equal(ui.chat.length,1);
    assert.match(ui.chat[0].mes,/对方来电[\s\S]*Lin: \[电话\] 问1[\s\S]*Alex: \[电话\] 答17[\s\S]*通话结束/);
    assert.match(ui.chat[0].mes,/答17（翻译）/);
    assert.doesNotMatch(batch.tokenText,/翻译/);
    assert.doesNotMatch(ui.chat[0].mes,/秘密|解读/);
});
