// Exercise the real exit and import code with an isolated Tavern chat.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as rules from '../conversation.js';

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
    const deps = { ...rules, document:doc,window:doc, user_avatar:'',power_user:{},getContext:()=>ctx,
        saveSettings(){},saveSettingsDebounced(){},extension_settings:{'st-pocket-phone':settings},
        eventSource:{emit},event_types:{MESSAGE_RECEIVED:'receive',CHARACTER_MESSAGE_RENDERED:'render'},
        showHomeClock(){},console:{warn(){},error(){}},toastr:{info(){},error(){},success(){}},
        summarize:t.mock.fn(async()=>'摘要'),
    };
    const api=new Function(...Object.keys(deps),
        src.slice(src.indexOf('const MODULE_NAME'),src.indexOf('jQuery(async () => {'))+`
        syncMemoryPage = unmountStPresetUi = stopPhoneOverlayGuard = exitPhonePresetSession = () => {};
        compressPhoneTranscript = summarize;
        loadThread();
        return {thread:activeThread, setMemory:setPhoneMemorySummary, state:getPhoneImportState(),
            close:closePhone, auto:()=>importPhoneThreadToMainChat({auto:true}),
            manual:()=>importPhoneThreadToMainChat({force:true})};
    `)(...Object.values(deps));
    return {...api, ctx, chat, root, btn, emit, settings, summarize:deps.summarize};
}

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

test('compressed memory gets the same wrapper and identical recompression is skipped',async t=>{
    const ui=setup(t);
    ui.ctx.getTokenCountAsync.mock.mockImplementation(async()=>999999);
    ui.thread.push({role:'user',text:'a',ts:1});
    await Promise.all([ui.auto(),ui.auto(),ui.close()]);
    assert.equal(ui.summarize.mock.callCount(),1);
    assert.equal(ui.chat[0].mes,wrapper('摘要'));
    ui.thread.push({role:'char',text:'b',ts:2});
    await ui.close();
    await ui.close();
    assert.equal(ui.summarize.mock.callCount(),2);
    assert.equal(ui.chat.length,1);
    assert.equal(ui.state.lastMsgTs,2);
    ui.setMemory('更新摘要');
    await ui.manual();
    await ui.close();
    assert.equal(ui.chat.length,2);
    assert.equal(ui.chat[1].mes,wrapper('更新摘要'));
});

test('a chat switch during compression cannot insert into the newly selected chat',async t=>{
    const ui=setup(t);
    const summary=Promise.withResolvers();
    ui.ctx.getTokenCountAsync.mock.mockImplementation(async()=>999999);
    ui.summarize.mock.mockImplementation(()=>summary.promise);
    ui.thread.push({role:'user',text:'a',ts:1});
    const task=ui.auto();
    await flush();
    ui.ctx.getCurrentChatId=()=> 'B';
    summary.resolve('记忆');
    assert.equal((await task).reason,'changed');
    assert.equal(ui.chat.length,0);
    assert.equal(ui.state.lastMsgTs,0);
    assert.equal(ui.ctx.saveChat.mock.callCount(),0);
});
