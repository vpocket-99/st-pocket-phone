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
                style:{}, value:'', disabled:false, focus(){}, innerHTML:'',
                append(row) {
                    row.isConnected=true;
                    this.innerHTML+=row.html;
                    row.remove=()=>{
                        row.isConnected=false;
                        this.innerHTML=this.innerHTML.replace(row.html,'');
                    };
                },
                classList:{remove(){},toggle(){}},
                querySelector:()=>icon, querySelectorAll:()=>[], icon,
                setAttribute(key, value) {this[key] = value;},
                addEventListener(event, fn) {this[event]=fn;},
            };
            elements.set(id, el);
        }
        return elements.get(id);
    }
    const doc = { addEventListener(event,fn){this[event]=fn;}, getElementById:element, querySelectorAll:()=>[],
        createElement(tag) {
            assert.equal(tag,'template');
            return {set innerHTML(html) {this.content={firstElementChild:{html,remove(){}}};}};
        },
        querySelector:sel => sel.includes('.pp-modal-open') ? null : element(sel.slice(1)) };
    const requests=[], errors=[], notices=[], hooks=new Map();
    const ctx = {
        characterId:0, characters:[{avatar:'A',name:'Alice'}], getCurrentChatId:()=>'test',
        chatCompletionSettings:{}, getChatCompletionModel:()=>'model',
        generate: async ()=>hooks.get('prompt')({chat:[{role:'user',content:api.turnInput()}]}),
        generateQuietPrompt: t.mock.fn(()=>new Promise(()=>{})),
        stopGeneration: t.mock.fn(),
    };
    const deps = {
        ...rules, ...stickers, user_avatar:'', power_user:{}, getContext:()=>ctx, document:doc, window:doc, extension_settings:{}, saveSettingsDebounced(){},
        requestAnimationFrame:fn=>fn(),
        event_types:{CHAT_COMPLETION_PROMPT_READY:'prompt',GENERATE_AFTER_DATA:'after'},
        eventSource:{on:(event,fn)=>hooks.set(event,fn),removeListener:event=>hooks.delete(event)},
        toastr:{error:(e,title)=>{ errors.push(e); notices.push({message:e,title}); },info(){},success(){}},
        console:{warn(){},info(){},error:(...e)=>errors.push(e)},
        createGenerationParameters:async (settings,model,type,messages)=>({generate_data:{messages}}),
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
        readFileAsDataUrl = async image => 'data:image/jpeg;base64,' + await image.text();
        return {requestModelReply, rerollBubbleAt, deleteBubbleAt, renderMessages, useThread, settings:getSettings(),
          queuePhoto, sendUserSticker, formatPhoneThreadPlainTranscript, turnInput:()=>phoneTurnData.phoneInput,
          thread:()=>activeThread, typing:()=>phoneTyping, busy:()=>!!activeReply};
    `);
    const api=load(...Object.values(deps));
    Object.assign(api.settings,{apiMode:mode,apiKey:'test',apiUrl:'https://example.org',apiModel:'test'});
    const input=element('pocket-phone-input');
    const type=text=>{input.value=text;input.input({});};
    const visible = () => [...element('pocket-phone-messages').innerHTML.matchAll(/data-idx="(\d+)"|pp-typing"/g)]
        .map(match => match[1] == null ? 'typing' : Number(match[1]));
    return { ...api, type, ctx, input, hooks, errors, notices, requests, visible,
        doc, autoToggle:element('pp-auto-enabled'),
        html:()=>element('pocket-phone-messages').innerHTML,
        button:element('pocket-phone-reply'), tick:ms=>t.mock.timers.tick(ms) };
}

test('only sent bubbles count: 2s for the first of each turn, 1s for every subsequent bubble', async t=>{
    const ui=setup(t);
    ui.type('你好');
    ui.tick(4999);
    assert.deepEqual(ui.visible(),[]);
    assert.deepEqual(ui.thread(),[]);
    ui.button.click();
    ui.tick(1999);
    assert.deepEqual(ui.visible(),[0]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,'typing']);
    assert.match(ui.html(),/aria-label="对方正在输入"/);
    assert.equal(ui.busy(),false);
    ui.tick(2999);
    ui.input.beforeinput();
    assert.deepEqual(ui.visible(),[0]);
    ui.type('在吗');
    ui.tick(1999);
    assert.deepEqual(ui.visible(),[0]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.button.click();
    ui.tick(999);
    assert.deepEqual(ui.visible(),[0,1]);
    ui.tick(1);
    ui.renderMessages();
    assert.deepEqual(ui.visible(),[0,1,'typing']);
    ui.type('出来喝咖啡吗');
    assert.deepEqual(ui.visible(),[0,1]);
    ui.button.click();
    ui.tick(999);
    assert.deepEqual(ui.visible(),[0,1,2]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,1,2,'typing']);
    ui.tick(3999);
    await flush();
    assert.equal(ui.requests.length,0);
    ui.tick(1);
    await flush();
    assert.equal(ui.requests.length,1);
    assert.deepEqual(ui.visible(),[0,1,2,'typing']);
    assert.equal(ui.button['aria-label'],'停止回复');
    ui.requests[0].resolve(new Response(sse('<msg>嗨</msg>')));
    await flush();
    assert.deepEqual(ui.thread().map(m=>m.text),['你好','在吗','出来喝咖啡吗','嗨']);
    ui.type('下一轮');
    ui.button.click();
    ui.tick(1999);
    assert.deepEqual(ui.visible(),[0,1,2,3,4]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,1,2,3,4,'typing']);
});

for (const seconds of [1,2]) {
    test(`a ${seconds}s reply deadline takes precedence over the preview with no stale dots`, async t=>{
        const ui=setup(t);
        ui.settings.autoReplySeconds=seconds;
        ui.type('第一条');
        ui.button.click();
        ui.tick(seconds*1000-1);
        assert.deepEqual(ui.visible(),[0]);
        ui.tick(1);
        await flush();
        assert.equal(ui.requests.length,1);
        assert.deepEqual(ui.visible(),[0,'typing']);
        ui.requests[0].resolve(new Response(sse('<msg>收到</msg>')));
        await flush();
        ui.tick(3000);
        assert.deepEqual(ui.visible(),[0,1]);
    });
}

test('Enter starts the 2s pause, while IME, cursor movement and tapping restart the wait', async t=>{
    const ui=setup(t);
    ui.type('先说一句');
    ui.input.keydown({key:'Enter',preventDefault(){}});
    ui.tick(1999);
    assert.deepEqual(ui.visible(),[0]);
    ui.tick(3000);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.input.compositionstart();
    assert.deepEqual(ui.visible(),[0]);
    ui.tick(6000);
    ui.input.value='再说一句';
    ui.input.compositionend();
    for (const action of [()=>ui.input.pointerdown(),()=>ui.input.keydown({key:'ArrowLeft'})]) {
        ui.tick(1999);
        assert.deepEqual(ui.visible(),[0]);
        ui.tick(3000);
        assert.deepEqual(ui.visible(),[0,'typing']);
        action();
        assert.deepEqual(ui.visible(),[0]);
    }
    ui.tick(4999);
    await flush();
    assert.equal(ui.requests.length,0);
    ui.tick(1);
    await flush();
    assert.equal(ui.requests.length,1);
    assert.deepEqual(ui.visible(),[0,1,'typing']);
    ui.button.click();
});

test('empty draft, Escape, background, chat switch and manual mode clear idle timers', async t=>{
    const ui=setup(t);
    ui.type('还在输入');
    ui.tick(200);
    ui.type('还在输入中');
    ui.tick(200);
    assert.deepEqual(ui.visible(),[]);
    ui.type('');
    ui.tick(5000);
    assert.deepEqual(ui.visible(),[]);
    for (const cancel of [
        ()=>ui.input.keydown({key:'Escape'}),
        ()=>{ui.doc.hidden=true;ui.doc.visibilitychange();ui.doc.hidden=false;},
        ()=>ui.useThread([]),
        ()=>ui.autoToggle.change({target:{checked:false}}),
    ]) {
        ui.useThread([]);
        ui.type('第一条');
        ui.button.click();
        ui.tick(2000);
        assert.deepEqual(ui.visible(),[0,'typing']);
        cancel();
        assert.deepEqual(ui.visible(),[0]);
        ui.tick(5000);
        assert.deepEqual(ui.visible(),[0]);
    }
    ui.useThread([]);
    ui.type('手动发送');
    ui.button.click();
    ui.tick(10000);
    await flush();
    assert.deepEqual(ui.visible(),[0]);
    assert.equal(ui.requests.length,0);
});

test('typing a new draft during a reply does not duplicate or cancel the live indicator', async t=>{
    const ui=setup(t);
    ui.type('第一轮');
    ui.tick(5000);
    await flush();
    ui.type('第二轮');
    ui.tick(2500);
    assert.deepEqual(ui.visible(),[0,'typing']);
    assert.equal(ui.requests[0].signal.aborted,false);
    ui.requests[0].resolve(new Response(sse('<msg>收到</msg>')));
    await flush();
    assert.deepEqual(ui.visible(),[0,1]);
    ui.input.beforeinput();
    assert.deepEqual(ui.visible(),[0,1]);
    ui.tick(6000);
    await flush();
    assert.equal(ui.requests.length,1);
});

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
        ['pp-composer-btn pp-composer-more','pp-photo-attach','pp-expression-toggle','pp-composer-btn pp-composer-send']);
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

test('with automatic replies off only a separate empty tap submits all queued bubbles', async t=>{
    const ui=setup(t,'custom');
    ui.settings.autoReplyEnabled=false;
    ui.type('first');
    ui.input.keydown({key:'Enter',preventDefault(){}});
    ui.type('second');
    ui.tick(30000);
    assert.equal(ui.requests.length,0);
    ui.button.click();
    assert.equal(ui.input.value,'');
    assert.match(ui.input.placeholder,/再点发送/);
    ui.tick(60000);
    await flush();
    assert.equal(ui.requests.length,0);
    ui.button.click();
    assert.equal(ui.button['aria-label'],'停止回复');
    await flush(); // Custom connections now assemble the same preset asynchronously.
    assert.equal(ui.requests.length,1);
    assert.equal(JSON.parse(ui.requests[0].body).messages[0].content, 'first\nsecond');
    assert.deepEqual(ui.thread().map(m=>m.text),['first','second']);
    assert.equal(ui.input.value,'');
    assert.equal(ui.button['aria-label'],'停止回复');
    ui.requests[0].resolve(new Response(sse('<msg>ok</msg>')));
    await flush();
    assert.deepEqual(ui.thread().map(m=>m.text),['first','second','ok']);
    assert.equal(ui.button['aria-label'],'发送消息');
});

test('a mobile edit invalidates the queued draft while the previous request finishes',async t=>{
    const ui=setup(t,'custom');
    ui.type('A');
    ui.tick(5000);
    await flush();
    ui.type('B');
    ui.tick(5000);
    ui.input.value='BC';
    ui.requests[0].resolve(new Response(sse('<msg>first</msg>')));
    await flush();
    ui.tick(4999);
    await flush();
    assert.equal(ui.requests.length,1);
    ui.tick(1);
    await flush();
    assert.equal(ui.requests.length,2);
    assert.equal(ui.thread().at(-1).text,'BC');
    ui.button.click();
});

test('failed turns can be dismissed or retried, retaining pending messages and unrelated metadata', async t=>{
    const ui=setup(t,'custom');
    ui.thread().push({role:'meta',text:'保留这条'});
    ui.type('别丢这条');
    const failed=ui.requestModelReply();
    await flush();
    ui.requests[0].resolve(new Response('',{status:429}));
    await failed;
    assert.equal(ui.thread()[1].pending,true);
    assert.match(ui.html(),/data-dismiss-error/);
    ui.deleteBubbleAt(2);
    assert.equal(ui.thread().length,2);
    ui.thread().push({role:'meta',text:'请求回复失败（旧提示）'});
    ui.button.click();
    assert.doesNotMatch(ui.html(),/请求回复失败/);
    await flush();
    ui.requests[1].resolve(new Response('',{status:503}));
    await flush();
    assert.equal(ui.thread().filter(m=>m.replyFailed).length,1);
    ui.button.click();
    assert.doesNotMatch(ui.html(),/请求回复失败/);
    await flush();
    ui.requests[2].resolve(new Response(sse('<msg>ok</msg>')));
    await flush();
    assert.deepEqual(ui.thread().map(m=>m.text),['保留这条','别丢这条','ok']);
    for (const req of ui.requests) assert.equal(JSON.parse(req.body).messages[0].content, '别丢这条');
});

test('reroll recalculates the selected index after deleting earlier errors',async t=>{
    const ui=setup(t,'custom');
    ui.thread().push({role:'meta',text:'请求回复失败'}, {role:'user',text:'问题'},
        {role:'char',text:'原回复'},{role:'user',text:'下一轮'});
    const done=ui.rerollBubbleAt(2);
    await flush();
    assert.deepEqual(ui.visible(),[0,'typing',2]);
    ui.requests[0].resolve(new Response(sse('<msg>新回复</msg>')));
    await done;
    assert.deepEqual(ui.thread().map(m=>m.text),['问题','新回复','下一轮']);
});

const photoPath = n => '/user/images/pocket-phone/pp_' + String(n).padStart(32, '0') + '.jpg';
const jpg = data => new Response(data, {headers:{'Content-Type':'image/jpeg'}});
test('photo and sticker previews share a single avatar row without starting a request', async t=>{
    const ui=setup(t);
    ui.settings.avatarDisplayMode='both';
    ui.queuePhoto(photoPath(1));
    ui.tick(1999);
    assert.deepEqual(ui.visible(),[0]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.tick(2900);
    ui.sendUserSticker({meaning:'挥手',url:'https://example.org/wave.png'});
    ui.tick(999);
    assert.deepEqual(ui.visible(),[0,1]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,1,'typing']);
    assert.equal((ui.html().match(/pp-msg-row char/g)||[]).length,1);
    ui.tick(3999);
    ui.input.compositionstart();
    assert.deepEqual(ui.visible(),[0,1]);
    assert.doesNotMatch(ui.html(),/pp-msg-row char/);
    ui.tick(5000);
    await flush();
    assert.equal(ui.requests.length,0);
});

for (const mode of ['st', 'custom']) {
    test(mode + ' sends consecutive texts in order without numbering, including quotes and rerolls', async t => {
        const ui = setup(t, mode);
        ui.useThread([
            {role:'user', text:'等等', pending:true},
            {role:'user', text:'六点', quote:{user:'小夏', text:'几点？'}, pending:true},
            {role:'user', text:'1. 买票\n2. 进站', pending:true},
        ]);
        const expected = '等等\n小夏回复「几点？」：六点\n1. 买票\n2. 进站';
        for (const i of [0, 1]) {
            const done = i ? ui.rerollBubbleAt(3) : ui.requestModelReply();
            await flush();
            const req = ui.requests[i];
            assert.equal(JSON.parse(req.body).messages[0].content, expected);
            req.resolve(new Response(sse('<msg>好</msg>')));
            await done;
        }
        assert.deepEqual(ui.errors, []);
    });

    test(mode + ' photos share one completion, map summaries to photos, and reroll with text only', async t => {
        const ui = setup(t, mode);
        ui.settings.autoReplyEnabled = false;
        ui.queuePhoto(photoPath(1));
        ui.type('哪个好？');
        ui.button.click();
        ui.queuePhoto(photoPath(2));
        assert.equal(ui.requests.length, 0);
        const done = ui.requestModelReply();
        await flush();
        for (let i = 0; i < 2; i++) {
            assert.equal(ui.requests[i].url, photoPath(i + 1));
            ui.requests[i].resolve(jpg(i ? 'YmJi' : 'YWFh'));
            await flush();
        }
        assert.equal(ui.requests.length, 3);
        const req = ui.requests[2];
        const messages = JSON.parse(req.body).messages;
        assert.equal(messages[0].content, '[照片]\n哪个好？\n[照片]');
        const last = messages.at(-1);
        assert.equal(last.role, 'user');
        assert.deepEqual(last.content.filter(p => p.type === 'image_url').map(p => p.image_url.url),
            ['data:image/jpeg;base64,YWFh','data:image/jpeg;base64,YmJi']);
        assert.equal(last.content[1].text,'照片 1');
        assert.equal(last.content[3].text,'照片 2');
        assert.doesNotMatch(req.body, /pocket-phone\/pp_/);
        req.stream();
        req.write(sse('<photo_mem') + sse('ory id="2">粉色帽子</photo_memory><msg>喜欢粉色</msg>'));
        await flush();
        assert.equal(ui.thread().at(-1).text, '喜欢粉色');
        req.write(sse('<photo_memory id=1>蓝色帽子</photo_memory>') + 'data: [DONE]\n\n');
        await done;
        assert.deepEqual(ui.thread().map(m=>m.photoSummary),['蓝色帽子',undefined,'粉色帽子',undefined]);
        assert.doesNotMatch(ui.html(), /帽子|photo_memory|base64/);
        assert.doesNotMatch(JSON.stringify(ui.thread()), /data:image|base64/);
        const transcript = ui.formatPhoneThreadPlainTranscript();
        assert.match(transcript, /\[照片\] 蓝色帽子[\s\S]*哪个好[\s\S]*\[照片\] 粉色帽子/);
        assert.doesNotMatch(transcript, /pocket-phone|base64/);
        const redo = ui.rerollBubbleAt(3);
        await flush();
        assert.equal(ui.requests.length,4);
        assert.doesNotMatch(ui.requests[3].body, /image_url|photo_memory|base64/);
        assert.equal(JSON.parse(ui.requests[3].body).messages[0].content, '[照片] 蓝色帽子\n哪个好？\n[照片] 粉色帽子');
        ui.requests[3].resolve(new Response(sse('<msg>都好</msg>')));
        await redo;
        assert.equal(ui.thread().at(-1).text,'都好');
        assert.deepEqual(ui.errors,[]);
    });
}

test('unavailable vision gives a safe error and keeps the original photo pending until a reply arrives', async t=>{
    const ui=setup(t);
    ui.queuePhoto(photoPath(1));
    const first=ui.requestModelReply();
    await flush();
    ui.requests[0].resolve(jpg('YWFh'));
    await flush();
    ui.requests[1].resolve(Response.json({error:{message:'unsupported image_url, do not echo'}},{status:400}));
    await first;
    assert.match(ui.thread()[1].text,/支持看图/);
    assert.doesNotMatch(ui.thread()[1].text,/echo/);
    assert.equal(ui.thread()[0].pending,true);
    assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(),0);
    const retry=ui.requestModelReply();
    await flush();
    assert.equal(ui.requests[2].url,photoPath(1));
    ui.requests[2].resolve(jpg('YWFh'));
    await flush();
    ui.requests[3].resolve(new Response(sse('<msg>真好看</msg>')));
    await retry;
    assert.equal(ui.thread()[0].photoSeen,true);
    assert.equal(ui.thread()[0].photoSummary,undefined);
    const redo=ui.rerollBubbleAt(0);
    await flush();
    assert.doesNotMatch(ui.requests[4].body,/image_url|photo_memory/);
    ui.requests[4].resolve(new Response(sse('<msg>喜欢</msg>')));
    await redo;
});

test('restored photo paths cannot fetch outside the local phone folder', async t=>{
    const ui=setup(t);
    ui.useThread([{role:'user', text:'[照片]', photoPath:'https://example.org/tracker',pending:true}]);
    await ui.requestModelReply();
    assert.equal(ui.requests.length,0);
    assert.doesNotMatch(ui.html(), /tracker/);
    assert.match(ui.thread().at(-1).text,/照片路径无效/);
});

test('photo memories stay out of thinking, nested messages and plain text even on a truncated stream', async ()=>{
    const seen=[], replies=[];
    const parser=rules.createTagStreamParser(b=>replies.push(b.text),(id,text)=>seen.push([id,text]));
    await parser.push('<think><photo_memory id="1">蓝色<msg>隐藏</msg>');
    await parser.push('</photo_memory>检查</think><msg>好看</msg><photo_memory id="2">漏掉结尾');
    await parser.end();
    assert.deepEqual(replies,['好看']);
    assert.deepEqual(seen,[[1,'蓝色 隐藏']]);
    assert.equal(parser.getThinking(),'检查');
    assert.equal(Array.from(rules.photoDescription('🌷'.repeat(151))).length,140);
});
