// Exercise the real composer, generation, SSE and cancellation code. Replace
// the host DOM and model endpoints only. No account, chat files or network.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as rules from '../conversation.js';
import * as stickers from '../stickers.js';

const source = readFileSync(new URL('../index.js',import.meta.url),'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const sse = text => 'data: ' + JSON.stringify({choices:[{delta:{content:text}}]}) + '\n\n';

function setup(t, mode = 'st') {
    t.mock.timers.enable({ apis:['setTimeout','Date'] });
    const elements = new Map();
    function element(id) {
        if (!elements.has(id)) {
            const icon = {scrollIntoView(){}};
            const el = {
                style:{}, value:'', disabled:false, focus(){},
                classList:{remove(){},toggle(){}},
                querySelector:()=>icon, querySelectorAll:()=>[], icon,
                setAttribute(key, value) {this[key] = value;},
                addEventListener(event, fn) {this[event]=fn;},
            };
            elements.set(id, el);
        }
        return elements.get(id);
    }
    const doc = { addEventListener(){}, getElementById:element, querySelectorAll:()=>[],
        querySelector:sel => sel.includes('.pp-modal-open') ? null : element(sel.slice(1)) };
    const requests=[], errors=[], notices=[], hooks=new Map();
    const ctx = {
        characterId:0, characters:[{avatar:'A',name:'Alice'}], getCurrentChatId:()=>'test',
        chatCompletionSettings:{}, getChatCompletionModel:()=>'model',
        generate: async ()=>hooks.get('prompt')({chat:[{role:'user',content:'request'}]}),
        generateQuietPrompt: t.mock.fn(()=>new Promise(()=>{})),
        stopGeneration: t.mock.fn(),
    };
    const deps = {
        ...rules, ...stickers, getContext:()=>ctx, document:doc, window:doc, extension_settings:{}, saveSettingsDebounced(){},
        requestAnimationFrame:fn=>fn(),
        event_types:{CHAT_COMPLETION_PROMPT_READY:'prompt',GENERATE_AFTER_DATA:'after'},
        eventSource:{on:(event,fn)=>hooks.set(event,fn),removeListener:event=>hooks.delete(event)},
        toastr:{error:(e,title)=>{ errors.push(e); notices.push({message:e,title}); },info(){},success(){}},
        console:{warn(){},info(){},error:(...e)=>errors.push(e)},
        createGenerationParameters:async ()=>({generate_data:{}}),
        fetch(url,{signal,body}) {
            const {promise,resolve,reject}=Promise.withResolvers();
            const req={url,signal,body,resolve,reject};
            req.stream=()=>{
                resolve(new Response(new ReadableStream({
                    start(c){ req.write=s=>c.enqueue(new TextEncoder().encode(s)); },
                    cancel(){ req.cancelled=true; },
                })));
            };
            requests.push(req);
            return promise;
        },
    };
    const load=new Function(...Object.keys(deps),
        source.slice(source.indexOf('const MODULE_NAME'),source.indexOf('jQuery(async () => {'))+`
        persistThread = () => {};
        phoneDataForTurn = text => ({phoneInput:text});
        boundCharacterKey = threadKey();
        bindComposer(document);
        useThread([]);
        return {requestModelReply, rerollBubbleAt, renderMessages, useThread, settings:getSettings(),
          thread:()=>activeThread, typing:()=>phoneTyping, busy:()=>!!activeReply};
    `);
    const api=load(...Object.values(deps));
    Object.assign(api.settings,{apiMode:mode,apiKey:'test',apiUrl:'https://example.org',apiModel:'test'});
    const input=element('pocket-phone-input');
    const type=text=>{input.value=text;input.input({});};
    const visible = () => [...element('pocket-phone-messages').innerHTML.matchAll(/data-idx="(\d+)"|pp-typing"/g)]
        .map(match => match[1] == null ? 'typing' : Number(match[1]));
    return { ...api, type, ctx, input, hooks, errors, notices, requests, visible,
        html:()=>element('pocket-phone-messages').innerHTML,
        button:element('pocket-phone-reply'), tick:ms=>t.mock.timers.tick(ms) };
}

test('stickers resolve from the requested catalog, survive pack changes, and reroll without loading model URLs', async t=>{
    const ui=setup(t,'custom');
    const url='https://example.org/look.gif?a=1&b=2';
    ui.settings.stickerPacks=stickers.parseStickerImport('偷看 '+url);
    ui.type('hi');
    const done=ui.requestModelReply();
    await flush();
    ui.settings.stickerPacks=[];
    const r=ui.requests[0];
    r.stream();
    r.write(sse('<表情>偷'));
    await flush();
    assert.deepEqual(ui.visible(),[0,'typing']);
    r.write(sse('看</表情>')+'data: [DONE]\n\n');
    await done;
    assert.equal(ui.thread()[1].role,'sticker');
    assert.equal(ui.thread()[1].stickerUrl,url);
    assert.match(ui.html(),/<img [^>]*src="https:\/\/example\.org\/look\.gif\?a=1&amp;b=2"/);
    const reroll=ui.rerollBubbleAt(1);
    await flush();
    ui.requests[1].resolve(new Response(sse('<表情>https://other.example/tracker.gif</表情>')));
    await reroll;
    assert.doesNotMatch(ui.html(),/tracker|<img/);
    assert.match(ui.html(),/\[表情\] 未知表情/);
    assert.deepEqual(ui.errors,[]);
});

for (const mode of ['st','custom']) {
    test(mode + ' stop before first byte, immediately retry and discard late response', async t=>{
        const ui=setup(t,mode);
        ui.type('hi');
        ui.button.click();
        ui.tick(5000);
        await flush();
        const first=ui.requests[0];
        assert.equal(ui.button['aria-label'],'停止回复');
        assert.match(ui.button.icon.className,/fa-stop/);
        assert.ok(ui.typing() && !ui.button.disabled);
        ui.button.click();
        assert.ok(first.signal.aborted);
        assert.equal(ui.button['aria-label'],'发送消息');
        assert.match(ui.button.icon.className,/fa-paper-plane/);
        assert.ok(!ui.typing() && !ui.button.disabled && !ui.busy());
        assert.equal(ui.thread()[0].pending,true);
        ui.button.click();
        await flush();
        first.resolve(new Response(sse('<msg>late</msg>')));
        await flush();
        assert.ok(ui.busy() && ui.typing() && !ui.button.disabled);
        const current=ui.requests[1];
        current.stream();
        current.write(sse('<msg>ok</msg>')+'data: [DONE]\n\n');
        await flush();
        assert.ok(!ui.busy() && !ui.typing() && !ui.button.disabled);
        assert.deepEqual(ui.thread().map(m=>m.text),['hi','ok']);
        assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(),0);
        assert.equal(ui.ctx.stopGeneration.mock.callCount(),0);
        assert.deepEqual(ui.errors,[]);
    });
}

test('automatic turn can be stopped during an open stream, preserving the draft without automatic resubmit', async t=>{
    const ui=setup(t);
    ui.type('first');
    ui.tick(5000);
    await flush();
    const r=ui.requests[0];
    r.stream();
    r.write(sse('<msg>kept</msg><voice>incomplete'));
    await flush();
    ui.type('draft');
    ui.tick(5000);
    ui.button.click();
    ui.tick(60000);
    await flush();
    assert.ok(r.signal.aborted && r.cancelled);
    assert.equal(ui.requests.length,1);
    assert.equal(ui.input.value,'draft');
    assert.deepEqual(ui.thread().map(m=>m.text),['first','kept']);
    assert.equal(ui.thread()[0].pending,false);
    assert.deepEqual(ui.errors,[]);
});

test('stop between bubbles cancels the gap and drops remaining audio and photos', async t=>{
    const ui=setup(t);
    ui.type('test');
    const done=ui.requestModelReply();
    await flush();
    ui.requests[0].resolve(new Response(sse('<msg>one</msg><voice>two</voice><ima>three</ima>')));
    await flush();
    assert.equal(ui.thread().length,2);
    assert.equal(ui.typing(),true);
    ui.button.click();
    await done;
    ui.tick(10000);
    assert.equal(ui.typing(),false);
    assert.deepEqual(ui.thread().map(m=>m.text),['test','one']);
    assert.deepEqual(ui.errors,[]);
});

test('stop during preset assembly removes hooks before any fetch or fallback',async t=>{
    const ui=setup(t);
    ui.ctx.generate=()=>new Promise(()=>{});
    ui.type('question');
    const done=ui.requestModelReply();
    assert.equal(ui.hooks.size,2);
    ui.button.click();
    await done;
    assert.equal(ui.hooks.size,0);
    assert.equal(ui.requests.length,0);
    assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(),0);
    assert.equal(ui.ctx.stopGeneration.mock.callCount(),0);
    assert.deepEqual(ui.errors,[]);
});

test('native fallback stops exactly once, without losing the previous reply during reroll',async t=>{
    const ui=setup(t);
    const before=[{role:'user',text:'question',pending:false},{role:'char',text:'original'}];
    ui.thread().push(...structuredClone(before));
    const done=ui.rerollBubbleAt(1);
    assert.deepEqual(ui.visible(),[0,'typing']);
    await flush();
    ui.requests[0].reject(new Error('simulate streaming failure'));
    await flush();
    assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(),1);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.button.click();
    assert.deepEqual(ui.visible(),[0,1]);
    await done;
    assert.equal(ui.ctx.stopGeneration.mock.callCount(),1);
    assert.deepEqual(ui.thread(),before);
    assert.deepEqual(ui.errors,[]);
});

test('switching conversations ends the old turn without clearing the new one',async t=>{
    const ui=setup(t);
    ui.type('first');
    const done=ui.requestModelReply();
    await flush();
    ui.useThread([]);
    assert.equal(ui.requests[0].signal.aborted,true);
    ui.type('second');
    ui.button.click();
    ui.tick(5000);
    ui.requests[0].reject(new Error('late failure'));
    await done;
    await flush();
    assert.ok(ui.typing() && ui.busy());
    assert.deepEqual(ui.thread().map(m=>m.text),['second']);
    ui.button.click();
    ui.requests[1].reject(new Error('stopped'));
    await flush();
    assert.deepEqual(ui.errors,[]);
});

test('successful reroll replaces just the selected group, only after the first complete bubble', async t=>{
    const ui=setup(t);
    ui.thread().push({role:'user',text:'first'},{role:'char',text:'old'},{role:'voice',text:'old voice'},
        {role:'user',text:'second'},{role:'char',text:'later'});
    const done=ui.rerollBubbleAt(0);
    assert.deepEqual(ui.visible(),[0,'typing',3,4]);
    await flush();
    const r=ui.requests[0];
    r.stream();
    r.write(sse('<msg>new'));
    await flush();
    assert.deepEqual(ui.thread().map(m=>m.text),['first','old','old voice','second','later']);
    assert.deepEqual(ui.visible(),[0,'typing',3,4]);
    r.write(sse('</msg>')+'data: [DONE]\n\n');
    await done;
    assert.deepEqual(ui.thread().map(m=>m.text),['first','new','second','later']);
    assert.deepEqual(ui.visible(),[0,1,2,3]);
    assert.equal(r.cancelled,true);
    assert.equal(ui.busy(),false);
    assert.deepEqual(ui.errors,[]);
});

test('reroll on a voice hides the whole reply immediately, and restores it on failure',async t=>{
    const ui=setup(t,'custom');
    const before=[
        {role:'user',text:'first'}, {role:'char',text:'previous',replyGroupId:'a'},
        {role:'user',text:'question'}, {role:'char',text:'old',replyGroupId:'b'},
        {role:'voice',text:'old voice',replyGroupId:'b'}, {role:'photo',text:'old photo',replyGroupId:'b'},
        {role:'user',text:'second'}, {role:'char',text:'later',replyGroupId:'c'},
    ];
    ui.thread().push(...structuredClone(before));
    ui.renderMessages();
    assert.deepEqual(ui.visible(),[0,1,2,3,4,5,6,7]);
    const done=ui.rerollBubbleAt(4);
    assert.deepEqual(ui.visible(),[0,1,2,'typing',6,7]);
    assert.deepEqual(ui.thread(),before);
    await flush();
    ui.renderMessages();
    assert.deepEqual(ui.visible(),[0,1,2,'typing',6,7]);
    ui.requests[0].reject(new Error('offline'));
    await done;
    assert.deepEqual(ui.visible(),[0,1,2,3,4,5,6,7]);
    assert.deepEqual(ui.thread(),before);
    assert.match(ui.errors.at(-1),/保留原回复/);
    assert.match(ui.notices[0].message,/连接失败或中断/);
    assert.match(ui.notices[0].title,/自定义连接/);
    assert.ok(!ui.busy());
});

for (const [name, mode, reply, reason] of [
    ['Tavern remapped unauthorized response', 'st',
        () => new Response('private-value', {status:400,statusText:'Unauthorized'}), /401.*鉴权/],
    ['gateway rate limit inside a stream', 'st',
        () => new Response('data: {"error":{"code":429,"message":"private-value"}}\n\ndata: [DONE]\n\n'), /429.*受限/],
    ['context error in a successful HTTP response', 'custom',
        () => Response.json({error:{code:'context_length_exceeded',message:'private-value'}}), /上下文过长/],
    ['last stream event without line break', 'custom',
        () => new Response('data: {"error":{"code":503,"message":"private-value"}}'), /503.*不可用/],
    ['truncated completion', 'st',
        () => new Response('data: {"choices":[{"finish_reason":"length"}]}\n\ndata: [DONE]\n\n'), /输出上限/],
    ['only hidden reasoning', 'custom',
        () => Response.json({choices:[{message:{reasoning_content:'private-value'}}]}), /没有短信正文/],
    ['content filter', 'st',
        () => Response.json({choices:[{finish_reason:'content_filter'}]}), /过滤/],
]) {
    test('reroll explains ' + name + ' without replacing text or resending', async t => {
        const ui = setup(t, mode);
        const before = [{role:'user',text:'question'}, {role:'char',text:'keep me'}];
        ui.thread().push(...structuredClone(before));
        const done = ui.rerollBubbleAt(1);
        await flush();
        ui.requests[0].resolve(reply());
        await done;
        assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(), 0);
        assert.equal(ui.requests.length, 1);
        assert.deepEqual(ui.thread(), before);
        assert.deepEqual(ui.visible(), [0,1]);
        assert.equal(ui.notices.length, 1);
        assert.match(ui.notices[0].title, mode === 'st' ? /酒馆连接/ : /自定义连接/);
        assert.match(ui.notices[0].message, reason);
        assert.match(ui.notices[0].message, /保留原回复/);
        assert.doesNotMatch(JSON.stringify(ui.errors), /private-value/);
    });
}

test('reroll tells the user when assembly failed before any request',async t=>{
    const ui=setup(t);
    ui.ctx.generate=async()=>{};
    ui.thread().push({role:'user',text:'q'},{role:'char',text:'original'});
    await ui.rerollBubbleAt(1);
    assert.equal(ui.requests.length,0);
    assert.match(ui.notices[0].message,/预设.*保留原回复/);
    assert.deepEqual(ui.visible(),[0,1]);
});

test('final SSE event without newline can deliver a replacement',async t=>{
    const ui=setup(t);
    ui.thread().push({role:'user',text:'q'},{role:'char',text:'original'});
    const done=ui.rerollBubbleAt(1);
    await flush();
    ui.requests[0].resolve(new Response(sse('<msg>new</msg>').trimEnd()));
    await done;
    assert.deepEqual(ui.thread().map(m=>m.text),['q','new']);
    assert.deepEqual(ui.errors,[]);
});

test('stopping a reroll between new bubbles keeps the delivered one and the next group',async t=>{
    const ui=setup(t,'custom');
    ui.thread().push({role:'user',text:'hi'}, {role:'char',text:'old'}, {role:'photo',text:'old photo'},
        {role:'char',text:'other group',replyGroupId:'other'});
    const done=ui.rerollBubbleAt(2);
    assert.deepEqual(ui.visible(),[0,'typing',3]);
    await flush();
    const r=ui.requests[0];
    r.stream();
    r.write(sse('<msg>new</msg><msg>never delivered</msg>'));
    await flush();
    assert.deepEqual(ui.visible(),[0,1,'typing',2]);
    ui.button.click();
    await done;
    assert.deepEqual(ui.visible(),[0,1,2]);
    assert.deepEqual(ui.thread().map(m=>m.text),['hi','new','other group']);
    assert.deepEqual(ui.errors,[]);
});

test('Escape stops a reply without sending the draft or rearming the idle timer',async t=>{
    const ui=setup(t);
    ui.settings.autoReplyEnabled=false;
    ui.type('initial');
    ui.button.click();
    await flush();
    ui.type('still editing');
    ui.input.keydown({key:'Escape',preventDefault(){},stopPropagation(){}});
    assert.equal(ui.requests[0].signal.aborted,true);
    ui.requests[0].reject(new Error('cancelled'));
    ui.tick(30000);
    await flush();
    assert.equal(ui.requests.length,1);
    assert.equal(ui.input.value,'still editing');
    assert.equal(ui.busy(),false);
    assert.deepEqual(ui.errors,[]);
});

test('LINE separates local days, keeps legacy messages and marks only answered messages as read', t=>{
    const ui = setup(t);
    t.mock.timers.setTime(new Date(2027, 0, 1, 0, 2).getTime());
    ui.settings.phoneTheme = 'line';
    const messages = [
        {role:'char', text:'old message'},
        {role:'user', text:'hi', ts:Date.now() - 180000},
        {role:'char', text:'hello', ts:Date.now() - 120000},
        {role:'user', text:'bye', ts:Date.now(), pending:true},
    ];
    ui.useThread(messages);
    ui.renderMessages();
    assert.deepEqual(ui.visible(), [0,1,2,3]);
    assert.deepEqual([...ui.html().matchAll(/<time[^>]*>([^<]+)<\/time>/g)].map(match=>match[1]),
        ['昨天','23:59','今天','00:00','00:02']);
    assert.match(ui.html(), /已读<time>23:59/);
    assert.match(ui.html(), /已发送<time>00:02/);
    ui.settings.phoneTheme = 'mint';
    ui.renderMessages();
    assert.doesNotMatch(ui.html(), /<time/);
    assert.match(ui.html(), /fa-check-double/);
});

test('one paper plane queues multiple bubbles without early requests or double-tap sends', async t=>{
    const composer=source.split('id="pocket-phone-composer"')[1].split('<section id="pp-expressions"')[0];
    assert.deepEqual([...composer.matchAll(/<button [^>]*class="([^"]+)"/g)].map(match=>match[1]),
        ['pp-composer-btn pp-composer-more','pp-line-bg','pp-expression-toggle','pp-composer-btn pp-composer-send']);
    assert.match(composer,/aria-controls="pp-expressions"/);
    assert.doesNotMatch(composer,/data-tab="stickers"/);
    assert.equal((composer.match(/id="pocket-phone-reply"/g)||[]).length,1);
    assert.match(composer,/fa-paper-plane/);
    const ui=setup(t);
    ui.settings.autoReplySeconds=3;
    ui.type('A');
    ui.button.click();
    ui.button.click();
    ui.tick(2400);
    ui.type('B');
    ui.button.click();
    ui.tick(2999);
    await flush();
    assert.equal(ui.requests.length,0);
    assert.deepEqual(ui.thread().map(m=>m.text),['A','B']);
    assert.equal(ui.input.value,'');
    ui.tick(1);
    await flush();
    assert.equal(ui.requests.length,1);
    assert.equal(ui.button['aria-label'],'停止回复');
    ui.requests[0].resolve(new Response(sse('<msg>ok</msg>')));
    await flush();
    ui.button.click();
    ui.tick(6000);
    await flush();
    assert.equal(ui.requests.length,1);
    assert.match(ui.button.icon.className,/fa-paper-plane/);
});

test('with automatic replies off the paper plane immediately submits queued bubbles and draft', async t=>{
    const ui=setup(t,'custom');
    ui.settings.autoReplyEnabled=false;
    ui.type('first');
    ui.input.keydown({key:'Enter',preventDefault(){}});
    ui.type('second');
    ui.tick(30000);
    assert.equal(ui.requests.length,0);
    ui.button.click();
    assert.equal(ui.button['aria-label'],'停止回复');
    await flush(); // Custom connections now assemble the same preset asynchronously.
    assert.equal(ui.requests.length,1);
    assert.deepEqual(ui.thread().map(m=>m.text),['first','second']);
    assert.equal(ui.input.value,'');
    assert.equal(ui.button['aria-label'],'停止回复');
    ui.requests[0].resolve(new Response(sse('<msg>ok</msg>')));
    await flush();
    assert.deepEqual(ui.thread().map(m=>m.text),['first','second','ok']);
    assert.equal(ui.button['aria-label'],'发送消息');
});
