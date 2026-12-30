import * as TurnPreview from '../turn-preview.js';
import * as Calls from '../calls.js';
import { linkedMessages } from '../linked-prompt.js';
import * as Groups from '../groups.js';
import * as Presets from '../preset-sync.js';
import * as Generation from '../generation.js';
// Exercise the real composer, generation, SSE and cancellation code. Replace
// the host DOM and model endpoints only. No account, chat files or network.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Wallet from '../wallet.js';
import * as WalletUI from '../wallet-ui.js';
import * as rules from '../conversation.js';
import * as stickers from '../stickers.js';
import { exportThread, importThread } from '../branches.js';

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
                style:{}, value:'', disabled:false, innerHTML:'',
                focus() { if (doc.activeElement !== this) { doc.activeElement=this; this.onfocus?.(); } },
                blur() { if (doc.activeElement === this) { doc.activeElement=null; this.onblur?.(); } },
                append(row) {
                    row.isConnected=true;
                    this.innerHTML+=row.html;
                    row.remove=()=>{
                        row.isConnected=false;
                        this.innerHTML=this.innerHTML.replace(row.html,'');
                    };
                },
                classList:{add(){},remove(){},toggle(){}},
                querySelector:()=>icon, querySelectorAll:()=>[], icon,
                setAttribute(key, value) {this[key] = value;},
                addEventListener(event, fn) {
                    if (event === 'focus' || event === 'blur') this['on'+event]=fn;
                    else this[event]=fn;
                },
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
    const preset = { prompts:[{identifier:'sms_user_input',role:'user',content:'{{phoneInput}}'}],
        prompt_order:[{character_id:100001,order:[{identifier:'sms_user_input',enabled:true}]}] };
    const world = {};
    const deps = { TurnPreview, Presets, linkedMessages, Groups, TavernHost:{getCharacterCardFields:()=>({})},TavernWorldInfo:world,
        Calls, ...rules, ...stickers, Wallet, WalletUI, Generation, user_avatar:'', power_user:{}, getContext:()=>ctx, document:doc, window:doc, extension_settings:{}, saveSettingsDebounced(){},
        requestAnimationFrame:fn=>fn(),
        event_types:{CHAT_COMPLETION_PROMPT_READY:'prompt',GENERATE_AFTER_DATA:'after'},
        eventSource:{on:(event,fn)=>hooks.set(event,fn),removeListener:event=>hooks.delete(event)},
        toastr:{error:(e,title)=>{ errors.push(e); notices.push({message:e,title}); },info(){},success(){}},
        console:{warn(){},info(){},error:(...e)=>errors.push(e)},
        createGenerationParameters:t.mock.fn(async (settings,model,type,messages)=>({generate_data:{messages}})),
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
        return {requestModelReply, generateViaMemoryModel, rerollBubbleAt, deleteBubbleAt, renderMessages, useThread, settings:getSettings(),
          smsPromptParts, toggleMessageThinking,
          savePhonePhoto, queuePhoto, editBubbleAt, sendUserSticker, recallBubbleAt, quoteMessage, getThreadPreview, formatPhoneThreadPlainTranscript, turnInput:()=>phoneTurnData.phoneInput,
          thread:()=>activeThread, typing:()=>phoneTyping, busy:()=>!!activeReply};
    `);
    const api=load(...Object.values(deps));
    Object.assign(api.settings,{calls:{incoming:'off'},phonePresetName:"test",phonePresets:{test:{settings:preset}},apiMode:mode,apiKey:'test',apiUrl:'https://example.org',apiModel:'test'});
    const input=element('pocket-phone-input');
    const type=text=>{input.value=text;input.input({});};
    const visible = () => [...element('pocket-phone-messages').innerHTML.matchAll(/data-idx="(\d+)"|pp-typing"/g)]
        .map(match => match[1] == null ? 'typing' : Number(match[1]));
    return { ...api, preset, world, type, ctx, input, hooks, errors, notices, requests, visible, build:deps.createGenerationParameters,
        doc, autoToggle:element('pp-auto-enabled'),
        html:()=>element('pocket-phone-messages').innerHTML,
        button:element('pocket-phone-reply'), tick:ms=>t.mock.timers.tick(ms) };
}

test('the display window does not format hidden bubbles, trim the transcript or change model history', t=>{
    const ui=setup(t);
    const messages=Array.from({length:103},(_,i)=>({role:i%2?'char':'user',text:'row '+i}));
    ui.settings.smsHistoryCount=80;
    ui.useThread(messages);
    const original=Object.getOwnPropertyDescriptor(messages[30],'text');
    Object.defineProperty(messages[30],'text',{get(){ throw new Error('formatted a hidden row'); }});
    ui.renderMessages();
    Object.defineProperty(messages[30],'text',original);
    assert.deepEqual(ui.visible(),Array.from({length:50},(_,i)=>i+53));
    assert.match(ui.html(),/加载前 50 条/);
    assert.equal(ui.thread().length,103);
    assert.deepEqual(ui.smsPromptParts(103).tail,messages);
    messages.push({role:'user',text:'newest'});
    ui.renderMessages();
    assert.deepEqual(ui.visible(),Array.from({length:50},(_,i)=>i+54));
    assert.match(ui.html(),/newest/);
});

test('earlier pages prepend at most 50 rows, stop at the beginning and reset for another thread', t=>{
    const ui=setup(t);
    const box=ui.doc.getElementById('pocket-phone-messages');
    box.querySelector=()=>null;
    box.contains=button=>button===older;
    ui.doc.createElement=()=>({set innerHTML(html){this.content={html,querySelectorAll:()=>[]};}});
    const older={replaceWith(page){
        box.innerHTML=page.html+box.innerHTML.replace(/^<button[^>]*class="pp-earlier-sms"[^>]*>.*?<\/button>/,'');
    }};
    const messages=Array.from({length:103},(_,i)=>({role:'char',text:'row '+i}));
    ui.useThread(messages);
    ui.renderMessages();
    for(const start of [3,0]){
        ui.renderMessages({older});
        assert.deepEqual(ui.visible(),Array.from({length:103-start},(_,i)=>i+start));
        assert.equal(ui.html().includes('pp-earlier-sms'),start>0);
    }
    ui.useThread(messages.slice(0,51));
    ui.renderMessages();
    assert.equal(ui.visible().length,50);
    assert.match(ui.html(),/加载前 1 条/);
    ui.useThread(messages.slice(0,50));
    ui.renderMessages();
    assert.equal(ui.visible().length,50);
    assert.doesNotMatch(ui.html(),/pp-earlier-sms/);
});

test('a historical reroll keeps its absolute index and typing position in a paged thread', async t=>{
    const ui=setup(t);
    const messages=Array.from({length:100},(_,i)=>({role:i%2?'char':'user',text:'row '+i}));
    ui.useThread(messages);
    const done=ui.rerollBubbleAt(85);
    assert.deepEqual(ui.visible().slice(30,37),[80,81,82,83,84,'typing',86]);
    await flush();
    ui.requests[0].resolve(new Response(sse('<msg>updated</msg>')));
    await done;
    assert.equal(ui.thread()[85].text,'updated');
    assert.equal(ui.thread()[5].text,'row 5');
    assert.deepEqual(ui.visible(),Array.from({length:50},(_,i)=>i+50));
});

test('opening a thought updates just the panel and never pins the chat to its end', t=>{
    const ui=setup(t);
    ui.useThread([{role:'char',text:'hello',thinking:'first line <sample>'}]);
    ui.renderMessages();
    assert.doesNotMatch(ui.html(),/first line/);
    const body={}, classList={toggle(){}};
    const panel={classList,hidden:true,scrollTop:50,querySelector:()=>body,getBoundingClientRect:()=>({top:210,height:400})};
    const button={classList,closest:()=>({dataset:{idx:'0'},querySelector:()=>panel}),
        setAttribute(k,v){this[k]=v;},getBoundingClientRect:()=>({top:180})};
    const box={scrollTop:320,scrollHeight:920,getBoundingClientRect:()=>({bottom:600})};
    ui.toggleMessageThinking(box,button);
    assert.equal(body.textContent,'first line <sample>');
    assert.equal(button['aria-expanded'],'true');
    assert.equal(panel.scrollTop,0);
    assert.equal(box.scrollTop,320);
    ui.toggleMessageThinking(box,button);
    assert.equal(panel.hidden,true);
    assert.equal(body.textContent,'');
    assert.equal(box.scrollTop,320);
});

test('every bubble previews the last two seconds without submitting the turn early', async t=>{
    const ui=setup(t);
    for (const [i,text] of ['你好','在吗','出来喝咖啡吗'].entries()) {
        ui.type(text);
        assert.doesNotMatch(ui.html(),/pp-typing/);
        ui.tick(2999);
        assert.equal(ui.input.value,text);
        assert.doesNotMatch(ui.html(),/pp-typing/);
        ui.button.click();
        ui.tick(2999);
        const sent=Array.from({length:i+1},(_,n)=>n);
        assert.deepEqual(ui.visible(),sent);
        ui.tick(1);
        assert.deepEqual(ui.visible(),[...sent,'typing']);
        ui.renderMessages();
        assert.deepEqual(ui.visible(),[...sent,'typing']);
        ui.tick(1999);
        assert.equal(ui.busy(),false);
        assert.equal(ui.requests.length,0);
    }
    ui.tick(1);
    await flush();
    assert.equal(ui.requests.length,1);
    assert.deepEqual(ui.visible(),[0,1,2,'typing']);
    assert.match(ui.html(),/aria-label="对方正在输入"/);
    assert.equal(ui.button['aria-label'],'停止回复');
    ui.requests[0].resolve(new Response(sse('<msg>嗨</msg>')));
    await flush();
    assert.deepEqual(ui.visible(),[0,1,2,3]);
    assert.deepEqual(ui.thread().map(m=>m.text),['你好','在吗','出来喝咖啡吗','嗨']);
});

for (const seconds of [3,8,300]) {
    test(`a ${seconds}s idle draft previews exactly two seconds early and restarts on edit`,async t=>{
        const ui=setup(t);
        ui.settings.autoReplySeconds=seconds;
        const previewAt=(seconds-2)*1000;
        ui.type('等等');
        ui.tick(previewAt-1);
        assert.deepEqual(ui.visible(),[]);
        ui.tick(1);
        assert.deepEqual(ui.visible(),['typing']);
        assert.equal(ui.input.value,'等等');
        assert.equal(ui.thread().length,0);
        ui.tick(1999);
        ui.input.beforeinput();
        assert.deepEqual(ui.visible(),[]);
        ui.type('等等我');
        ui.tick(previewAt-1);
        assert.deepEqual(ui.visible(),[]);
        ui.tick(1);
        assert.deepEqual(ui.visible(),['typing']);
        ui.tick(1999);
        await flush();
        assert.equal(ui.requests.length,0);
        ui.tick(1);
        await flush();
        assert.equal(ui.requests.length,1);
        assert.deepEqual(ui.visible(),[0,'typing']);
        assert.equal(ui.thread()[0].text,'等等我');
        ui.button.click();
        assert.deepEqual(ui.visible(),[0]);
    });
}

for (const seconds of [1,2]) {
    test(`a ${seconds}s reply deadline displays dots only during generation`, async t=>{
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

test('Enter starts the idle timer, while IME, cursor movement and tapping restart the wait', async t=>{
    const ui=setup(t);
    ui.type('先说一句');
    ui.input.keydown({key:'Enter',preventDefault(){}});
    ui.tick(4999);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.input.compositionstart();
    assert.deepEqual(ui.visible(),[0]);
    ui.tick(6000);
    ui.input.value='再说一句';
    ui.input.compositionend();
    for (const action of [()=>ui.input.pointerdown(),()=>ui.input.keydown({key:'ArrowLeft'})]) {
        ui.tick(4999);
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

test('soft keyboard hints pause before text appears and a final commit restores the full wait', async t=>{
    const ui=setup(t);
    ui.type('先说一句');
    ui.button.click();
    for (const event of [{key:'Process'}, {key:'Unidentified'}, {which:229}, {key:'Dead'}]) {
        ui.tick(3000);
        assert.deepEqual(ui.visible(),[0,'typing']);
        ui.input.keydown(event);
        ui.input.keyup(event);
        assert.deepEqual(ui.visible(),[0]);
        ui.tick(10000);
        assert.equal(ui.busy(),false);
        ui.type('还在');
    }
    ui.input.compositionupdate();
    ui.input.input({inputType:'insertCompositionText',isComposing:true});
    ui.tick(10000);
    assert.deepEqual(ui.visible(),[0]);
    ui.input.compositionend();
    ui.tick(3000);
    ui.input.input({inputType:'insertCompositionText'});
    ui.tick(6000);
    assert.deepEqual(ui.visible(),[0]);
    ui.input.compositionupdate();
    ui.input.value='还在写';
    ui.input.input({inputType:'insertFromComposition',isComposing:false});
    ui.tick(3000);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.input.compositionstart();
    ui.input.compositionend();
    ui.input.input({inputType:'insertCompositionText',isComposing:false});
    ui.tick(4999);
    assert.equal(ui.busy(),false);
    ui.tick(1);
    await flush();
    assert.equal(ui.requests.length,1);
    assert.equal(ui.thread()[1].text,'还在写');
    ui.button.click();
});

test('caret changes restart both deadlines even without a keystroke, duplicate events do not', async t=>{
    const ui=setup(t);
    ui.input.focus();
    ui.type('移动光标');
    ui.tick(2999);
    ui.input.selectionStart=ui.input.selectionEnd=1;
    ui.tick(1);
    assert.deepEqual(ui.visible(),[]);
    for (const target of [ui.input,ui.doc]) {
        ui.tick(3000);
        assert.deepEqual(ui.visible(),['typing']);
        ui.input.selectionEnd++;
        target.selectionchange();
        assert.deepEqual(ui.visible(),[]);
    }
    ui.tick(4999);
    ui.input.selectionStart=2;
    ui.tick(1);
    assert.deepEqual(ui.visible(),[]);
    ui.tick(2999);
    ui.doc.selectionchange();
    ui.input.select();
    ui.tick(1);
    assert.deepEqual(ui.visible(),['typing']);
    ui.tick(2000);
    await flush();
    assert.equal(ui.requests.length,1);
    ui.button.click();
});

test('a focused draft waits through candidate selection and replies without losing focus', async t=>{
    const ui=setup(t);
    ui.input.focus();
    ui.type('在吗');
    ui.tick(3000);
    assert.deepEqual(ui.visible(),['typing']);
    ui.input.compositionstart();
    assert.deepEqual(ui.visible(),[]);
    ui.tick(60000);
    assert.equal(ui.busy(),false);
    ui.input.compositionupdate();
    ui.input.input({isComposing:true,inputType:'insertCompositionText'});
    ui.tick(60000);
    assert.deepEqual(ui.visible(),[]);
    ui.input.value='在吗，等一下';
    ui.input.compositionend();
    ui.tick(2999);
    assert.deepEqual(ui.visible(),[]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),['typing']);
    ui.tick(1999);
    assert.equal(ui.busy(),false);
    ui.tick(1);
    await flush();
    assert.equal(ui.doc.activeElement,ui.input);
    assert.equal(ui.requests.length,1);
    assert.deepEqual(ui.thread().map(m=>m.text),['在吗，等一下']);
    ui.button.click();
});

test('focus changes alone never postpone the reply to a sent bubble', async t=>{
    const ui=setup(t);
    ui.type('有件事');
    ui.button.click();
    assert.equal(ui.doc.activeElement,ui.input);
    ui.tick(2999);
    ui.input.blur();
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.input.focus();
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.tick(1999);
    assert.equal(ui.busy(),false);
    ui.tick(1);
    await flush();
    assert.equal(ui.doc.activeElement,ui.input);
    assert.equal(ui.requests.length,1);
    assert.deepEqual(ui.thread().map(m=>m.text),['有件事']);
    ui.button.click();
});

test('empty draft, Escape, background, chat switch and manual mode clear the idle timer', async t=>{
    const ui=setup(t);
    ui.type('还在输入');
    ui.tick(200);
    ui.type('还在输入中');
    ui.tick(2999);
    assert.deepEqual(ui.visible(),[]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),['typing']);
    ui.type('');
    assert.deepEqual(ui.visible(),[]);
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
        ui.tick(3000);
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

for (const mode of ['st','custom']) {
    test('reply pacing counts elapsed streaming time and separates batched bubbles via '+mode, async t=>{
        const ui=setup(t,mode);
        t.mock.method(Math,'random',()=>0);
        ui.type('test');
        const done=ui.requestModelReply();
        await flush();
        const r=ui.requests[0];
        r.stream();
        r.write(sse('<msg>一</msg>'));
        await flush();
        assert.equal(ui.thread().length,2);
        ui.tick(800);
        r.write(sse('<msg>二</msg><msg>三</msg>'));
        await flush();
        assert.ok(ui.typing());
        ui.tick(449);
        await flush();
        assert.equal(ui.thread().length,2);
        ui.tick(1);
        await flush();
        assert.equal(ui.thread().length,3);
        ui.tick(1250);
        await flush();
        assert.equal(ui.thread().length,4);
        ui.tick(6100);
        r.write(sse('<msg>四</msg>')+'data: [DONE]\n\n');
        await done;
        assert.deepEqual(ui.thread().map(m=>m.text),['test','一','二','三','四']);
        assert.equal(ui.typing(),false);
        assert.deepEqual(ui.errors,[]);
    });
}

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
    ui.world.getSortedEntries=()=>new Promise(()=>{});
    ui.type('question');
    const done=ui.requestModelReply();
    assert.equal(ui.hooks.size,0);
    ui.button.click();
    await done;
    assert.equal(ui.hooks.size,0);
    assert.equal(ui.requests.length,0);
    assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(),0);
    assert.equal(ui.ctx.stopGeneration.mock.callCount(),0);
    assert.deepEqual(ui.errors,[]);
});

test('native retry leaves a disabled wallet rule out of the request', async t => {
    const ui = setup(t);
    ui.type('问题');
    const done = ui.requestModelReply();
    await flush();
    ui.requests[0].reject(new Error('simulate streaming failure'));
    await flush();
    assert.deepEqual(JSON.parse(ui.requests[1].body).messages,JSON.parse(ui.requests[0].body).messages);
    assert.equal(JSON.parse(ui.requests[1].body).stream,false);
    ui.requests[1].resolve(Response.json({choices:[{message:{content:'<msg>回复</msg>'}}]}));
    await done;
    assert.deepEqual(ui.errors, []);
    assert.equal(ui.thread().at(-1).text, '回复');
    assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(),0);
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
    assert.deepEqual(JSON.parse(ui.requests[1].body).messages,JSON.parse(ui.requests[0].body).messages);
    assert.equal(JSON.parse(ui.requests[1].body).stream,false);
    ui.requests[1].signal.addEventListener("abort",()=>ui.requests[1].reject(ui.requests[1].signal.reason));
    assert.equal(ui.ctx.generateQuietPrompt.mock.callCount(),0);
    assert.equal(ui.requests.length,2);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.button.click();
    assert.deepEqual(ui.visible(),[0,1]);
    await done;
    assert.equal(ui.ctx.stopGeneration.mock.callCount(),0);
    assert.ok(ui.requests[1].signal.aborted);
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

test('custom chat sends the live preset reply limit on each request, including rerolls', async t=>{
    const ui=setup(t,'custom');
    Object.assign(ui.preset,{openai_max_context:2000000,openai_max_tokens:12000});
    ui.type('hello');
    const first=ui.requestModelReply();
    await flush();
    assert.equal(JSON.parse(ui.requests[0].body).max_tokens,12000);
    ui.requests[0].resolve(new Response(sse('<msg>ok</msg>')));
    await first;

    const cases=[['16384',16384],[512,512],[undefined],[0],[-1],[1.5],['invalid']];
    for (const [value,expected] of cases) {
        ui.preset.openai_max_tokens=value;
        const done=ui.rerollBubbleAt(1);
        await flush();
        const req=ui.requests.at(-1);
        const body=JSON.parse(req.body);
        assert.equal(body.max_tokens,expected);
        req.resolve(new Response(sse('<msg>new</msg>')));
        await done;
    }
    assert.equal(ui.requests.length,1+cases.length);
    assert.deepEqual(ui.errors,[]);
});

test('custom chat through the local Tavern proxy uses the edited limit when retrying a truncated reply', async t=>{
    const ui=setup(t,'custom');
    ui.doc.location=new URL('http://127.0.0.1:8000');
    ui.ctx.getRequestHeaders=()=>({});
    ui.preset.openai_max_tokens=256;
    ui.type('hello');
    const first=ui.requestModelReply();
    await flush();
    assert.equal(ui.requests[0].url,'/api/backends/chat-completions/generate');
    assert.equal(JSON.parse(ui.requests[0].body).max_tokens,256);
    ui.requests[0].resolve(Response.json({choices:[{finish_reason:'length',message:{reasoning_content:'example'}}]}));
    await first;
    assert.match(ui.thread().at(-1).text,/已达到输出上限/);
    assert.equal(ui.requests.length,1);
    ui.preset.openai_max_tokens=8192;
    const retry=ui.requestModelReply();
    await flush();
    assert.equal(JSON.parse(ui.requests[1].body).max_tokens,8192);
    ui.requests[1].resolve(new Response(sse('<msg>ok</msg>')));
    await retry;
    assert.deepEqual(ui.thread().map(m=>m.text),['hello','ok']);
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
    ui.preset.prompt_order[0].order=[];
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
    assert.match(ui.html(), /pp-sms-time/);
    assert.doesNotMatch(ui.html(), /pp-line-day/);
    assert.match(ui.html(), /fa-check-double/);
});

test('iOS groups messages by sender, separates time gaps and keeps one outgoing receipt', t=>{
    const ui = setup(t);
    t.mock.timers.setTime(new Date(2027, 0, 1, 0, 8).getTime());
    ui.settings.phoneTheme = 'ios';
    const messages = [
        {role:'char', text:'legacy'},
        {role:'char', text:'hi', ts:Date.now() - 9*60000},
        {role:'char', text:'happy new year', ts:Date.now() - 8*60000},
        {role:'user', text:'you too', ts:Date.now() - 7*60000},
        {role:'user', text:'thanks', ts:Date.now() - 6*60000},
        {role:'user', text:'one more thing', ts:Date.now(), pending:true},
    ];
    ui.useThread(messages);
    ui.renderMessages();
    assert.deepEqual(ui.visible(), [0,1,2,3,4,5]);
    assert.deepEqual([...ui.html().matchAll(/pp-ios-time">([^<]+)/g)].map(match=>match[1]),
        ['昨天 23:59','今天 00:00','今天 00:08']);
    assert.equal(ui.html().match(/pp-ios-joined/g)?.length, 1);
    assert.equal(ui.html().match(/pp-ios-status/g)?.length, 1);
    assert.match(ui.html(), /pp-ios-status">已发送/);
    messages.at(-1).pending = false;
    ui.useThread([...messages, {role:'char', text:'go ahead', ts:Date.now()}]);
    ui.renderMessages();
    assert.match(ui.html(), /pp-ios-status">已读/);
    ui.settings.phoneTheme = 'line';
    ui.renderMessages();
    assert.doesNotMatch(ui.html(), /pp-ios-/);
});

test('one paper plane queues multiple bubbles without early requests or double-tap sends', async t=>{
    const composer=source.split('id="pocket-phone-composer"')[1].split('<section id="pp-expressions"')[0];
    assert.deepEqual([...composer.matchAll(/<button [^>]*class="([^"]+)"/g)].map(match=>match[1]),
        ['pp-composer-btn pp-composer-more','pp-photo-attach','pp-voice-attach','pp-expression-toggle','pp-composer-btn pp-composer-send']);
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
    assert.equal(JSON.parse(ui.requests[0].body).messages.find(m=>m.role==='user').content, 'first\nsecond');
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
    for (const req of ui.requests) assert.equal(JSON.parse(req.body).messages.find(m=>m.role==='user').content, '别丢这条');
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

function startPhotoUpload(ui) {
    ui.ctx.getRequestHeaders = () => ({});
    const upload = ui.savePhonePhoto('data:image/jpeg;base64,YWFh', new AbortController().signal);
    const request = ui.requests.at(-1);
    assert.equal(request.url, '/api/images/upload');
    const { filename } = JSON.parse(request.body);
    return { upload, request, expected: '/user/images/pocket-phone/' + filename + '.jpg' };
}

for (const prefix of ['/', '']) {
    test(`photo upload returning ${prefix}user/images/ uses the canonical path for display and model input`, async t => {
        const ui = setup(t);
        ui.settings.autoReplyEnabled = false;
        const { upload, request, expected } = startPhotoUpload(ui);
        request.resolve(Response.json({ path: prefix + expected.slice(1) }));
        ui.queuePhoto(await upload);
        assert.equal(ui.thread()[0].photoPath, expected);
        assert.ok(ui.html().includes('src="' + expected + '"'));
        const done = ui.requestModelReply();
        await flush();
        assert.equal(ui.requests[1].url, expected);
        ui.requests[1].resolve(jpg('YWFh'));
        await flush();
        const completion = ui.requests[2];
        const content = JSON.parse(completion.body).messages.at(-1).content;
        assert.equal(content.find(p => p.type === 'image_url').image_url.url, 'data:image/jpeg;base64,YWFh');
        completion.resolve(new Response(sse('<msg>收到</msg>')));
        await done;
        assert.deepEqual(ui.errors, []);
    });
}

test('photo upload rejects malformed paths and files other than the one just uploaded', async t => {
    const ui = setup(t);
    for (const invalid of [
        path => 'https://example.org' + path,
        path => '/' + path,
        path => path.replace('pocket-phone/', 'other/'),
        path => path.slice(1).replace('pocket-phone/', 'other/../pocket-phone/'),
        path => path.replace('.jpg', '.png'),
        path => path + '?preview',
        path => path.replace(/pp_(.)/, (_, first) => first === '0' ? 'pp_1' : 'pp_0'),
        path => [path.slice(1)],
        () => null,
        () => undefined,
    ]) {
        const { upload, request, expected } = startPhotoUpload(ui);
        const path = invalid(expected);
        request.resolve(Response.json({ path }));
        await assert.rejects(upload, /Invalid photo upload path/, String(path));
    }
});

test('description cards keep the draft with its quote and can be edited or recalled', async t=>{
    const ui=setup(t);
    ui.settings.autoReplyEnabled=false;
    ui.queuePhoto(null,'  ');
    ui.queuePhoto(null,'<img>');
    assert.deepEqual(ui.thread(),[]);
    ui.quoteMessage({role:'char',text:'看到了吗'});
    ui.type('刚看到');
    ui.queuePhoto(null,' 一只小猫  ');
    const photo=ui.thread()[0];
    assert.equal(photo.role,'user');
    assert.equal(photo.quote,undefined);
    assert.equal(photo.photoPath,undefined);
    assert.equal(photo.photoSummary,'一只小猫');
    assert.match(ui.html(),/class="pp-photo" data-media-act="expand"/);
    assert.doesNotMatch(ui.html(),/一只小猫|pp-user-photo/);
    assert.equal(ui.getThreadPreview({threads:[{messages:ui.thread()}]}),'[照片]');
    ui.editBubbleAt(0);
    ui.doc.getElementById('pp-edit-bubble-text').value='小猫趴在窗台上';
    ui.doc.getElementById('pp-modal-ok').onclick();
    assert.equal(rules.messageContent(photo),'[照片] 小猫趴在窗台上');
    ui.button.click();
    assert.equal(ui.thread()[1].quote.text,'看到了吗');
    ui.quoteMessage(photo);
    ui.queuePhoto(null,'楼下有一只狗');
    assert.equal(ui.thread()[2].quote.photo,true);
    assert.match(rules.messageContent(ui.thread()[2]),/回复「\[照片\] 小猫趴在窗台上」：\[照片\] 楼下有一只狗/);
    t.mock.method(Math,'random',()=>0);
    ui.recallBubbleAt(0);
    assert.equal(ui.thread()[2].quote,undefined);
    assert.doesNotMatch(ui.formatPhoneThreadPlainTranscript(),/窗台/);
    ui.tick(10000);
    await flush();
    assert.equal(ui.requests.length,0);
});

for (const mode of ['st','custom']) {
    test(mode+' sends handwritten photo descriptions as text only on idle reply and reroll',async t=>{
        const ui=setup(t,mode);
        ui.queuePhoto(null,' 日落时的海边 ');
        ui.tick(2999);
        assert.deepEqual(ui.visible(),[0]);
        ui.tick(1);
        assert.deepEqual(ui.visible(),[0,'typing']);
        ui.tick(1999);
        assert.equal(ui.requests.length,0);
        ui.tick(1);
        await flush();
        for (const i of [0,1]) {
            if (i) {
                ui.useThread(JSON.parse(JSON.stringify(ui.thread())));
                void ui.rerollBubbleAt(1);
                await flush();
            }
            assert.equal(ui.requests.length,i+1);
            const req=ui.requests[i];
            assert.doesNotMatch(req.body,/image_url|photo_memory|base64|pocket-phone\//);
            assert.equal(JSON.parse(req.body).messages.find(m=>m.role==='user').content,'[照片] 日落时的海边');
            req.resolve(new Response(sse('<msg>好漂亮</msg>')));
            await flush();
        }
        assert.match(ui.formatPhoneThreadPlainTranscript(),/\[照片\] 日落时的海边/);
        assert.deepEqual(ui.errors,[]);
    });

    test(mode+' only attaches real photos in a mixed batch and never overwrites a hand-written description',async t=>{
        const ui=setup(t,mode);
        ui.settings.autoReplyEnabled=false;
        ui.queuePhoto(null,'画里的猫');
        ui.queuePhoto(photoPath(1));
        ui.queuePhoto(null,'沙发上的猫');
        const done=ui.requestModelReply();
        await flush();
        assert.equal(ui.requests[0].url,photoPath(1));
        ui.requests[0].resolve(jpg('YWFh'));
        await flush();
        assert.equal(ui.requests.length,2);
        const req=ui.requests[1];
        const messages=JSON.parse(req.body).messages;
        assert.equal(messages.find(m=>m.role==='user').content,'[照片] 画里的猫\n[照片]\n[照片] 沙发上的猫');
        assert.equal(messages.at(-1).content.filter(p=>p.type==='image_url').length,1);
        req.resolve(new Response(sse('<photo_memory id="1">树上的猫</photo_memory><msg>三只猫！</msg>')));
        await done;
        assert.deepEqual(ui.thread().slice(0,3).map(m=>m.photoSummary),['画里的猫','树上的猫','沙发上的猫']);
        assert.deepEqual(ui.errors,[]);
    });
}

test('photo and sticker previews share the same timing and leave no extra avatar row', async t=>{
    const ui=setup(t);
    ui.settings.avatarDisplayMode='both';
    ui.queuePhoto(photoPath(1));
    ui.tick(2999);
    assert.deepEqual(ui.visible(),[0]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,'typing']);
    ui.sendUserSticker({meaning:'挥手',url:'https://example.org/wave.png'});
    ui.tick(2999);
    assert.deepEqual(ui.visible(),[0,1]);
    ui.tick(1);
    assert.deepEqual(ui.visible(),[0,1,'typing']);
    assert.equal((ui.html().match(/pp-msg-row char/g)||[]).length,1);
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
            assert.equal(JSON.parse(req.body).messages.find(m=>m.role==='user').content, expected);
            req.resolve(new Response(sse('<msg>好</msg>')));
            await done;
        }
        assert.deepEqual(ui.errors, []);
    });

    test(mode + ' photos share one completion, map summaries to photos, and reroll with text only', async t => {
        const ui = setup(t, mode);
        ui.preset.inline_image_quality='low';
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
        assert.equal(messages.find(m=>m.role==='user').content, '[照片]\n哪个好？\n[照片]');
        const last = messages.at(-1);
        assert.equal(last.role, 'user');
        assert.deepEqual(last.content.filter(p => p.type === 'image_url').map(p => p.image_url.url),
            ['data:image/jpeg;base64,YWFh','data:image/jpeg;base64,YmJi']);
        if (mode === 'custom') assert.equal(last.content[2].image_url.detail, 'low');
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
        assert.equal(JSON.parse(ui.requests[3].body).messages.find(m=>m.role==='user').content, '[照片] 蓝色帽子\n哪个好？\n[照片] 粉色帽子');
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

test('five-minute or main-chat gaps produce display-only separators in all themes',t=>{
    const ui=setup(t);
    const start=new Date(2027,4,20,12,0).getTime();
    t.mock.timers.setTime(start+8*60000);
    const sms=[0,1,2,7].map((minute,i)=>({role:i%2?'char':'user',text:'hello',ts:start+minute*60000}));
    ui.ctx.chat=[{mes:'main turn',send_date:start+90000}];
    ui.useThread(sms);
    for(const theme of ['ink','mint','garden','bunny-post','cherry-tea','mono','line','ios']){
        ui.settings.phoneTheme=theme;
        ui.renderMessages();
        assert.equal(ui.html().match(/class="pp-(?:ios-time|line-day|sms-time)"/g)?.length,3,theme);
        assert.deepEqual(ui.visible(),[0,1,2,3]);
        assert.doesNotMatch(ui.formatPhoneThreadPlainTranscript(),/12:|今天|main turn/);
    }
});

for (const mode of ['st', 'custom']) {
    test(mode + ' uses only the edited recall instructions and freezes each recall at its own percentage', async t => {
        const ui = setup(t, mode);
        const override = ui.settings.characterOverrides['char:A'] = { recallSeenPercent: 0 };
        ui.preset.prompts.push({identifier:'pp_phone_recall',role:'user',content:'自定义规则 <撤回>原话</撤回>'});
        ui.preset.prompt_order[0].order.unshift({identifier:'pp_phone_recall',enabled:true});
        for (const [idx, text] of ['不许看到', '可以看到'].entries()) {
            override.recallSeenPercent = idx * 100;
            ui.type(text);
            ui.button.click();
            ui.recallBubbleAt(idx);
        }
        override.recallSeenPercent = 0;
        ui.tick(5000);
        await flush();
        const req = ui.requests[0];
        assert.equal(req.body.split('<撤回>').length, 2);
        assert.match(req.body, /自定义规则/);
        assert.doesNotMatch(req.body, /不许看到/);
        assert.equal(JSON.parse(req.body).messages.at(-1).content, '用户撤回了一条消息\n用户撤回了一条消息：可以看到');
        req.resolve(new Response(sse('<msg>嗯</msg>')));
        await flush();
    });

    test(mode + ' recalls are stable across the idle deadline, actual requests, history and reroll', async t => {
        const ui = setup(t, mode);
        ui.type('隐藏这句');
        ui.button.click();
        ui.quoteMessage(ui.thread()[0]);
        ui.type('这句照发');
        ui.button.click();
        ui.type('看得到的原文');
        ui.button.click();
        ui.tick(3500); // The idle ellipsis is not a submitted request.
        const random = t.mock.method(Math, 'random', () => 0.1);
        ui.recallBubbleAt(0);
        random.mock.mockImplementation(() => 0.9);
        ui.recallBubbleAt(2);
        assert.equal(random.mock.callCount(), 2);
        random.mock.restore();
        assert.doesNotMatch(ui.html(), /隐藏这句|看得到的原文/);
        assert.equal(ui.thread()[1].quote, undefined);
        ui.tick(5000);
        await flush();
        const input = '用户撤回了一条消息\n这句照发\n用户撤回了一条消息：看得到的原文';
        assert.equal(ui.requests.length, 1);
        const req = ui.requests[0];
        assert.equal(JSON.parse(req.body).messages.find(m=>m.role==='user').content, input);
        assert.doesNotMatch(req.body, /<撤回>.*<\/撤回>/);
        assert.doesNotMatch(req.body, /隐藏这句/);
        ui.recallBubbleAt(1); // Already generating: this must be UI-only.
        assert.ok(ui.busy());
        assert.doesNotMatch(ui.html(), /这句照发/);
        req.resolve(new Response(sse('<撤回>秘密内容</撤回>')));
        await flush();
        assert.equal(ui.thread().at(-1).recall, 'char');
        assert.match(ui.html(), /对方撤回了一条消息.*偷看/);
        assert.doesNotMatch(ui.html(), /秘密内容/);
        assert.equal(ui.getThreadPreview({threads:[{messages:ui.thread()}]}), '对方撤回了一条消息');
        assert.match(ui.formatPhoneThreadPlainTranscript(), /这句照发/);
        assert.doesNotMatch(ui.formatPhoneThreadPlainTranscript(), /隐藏这句/);
        ui.useThread(JSON.parse(JSON.stringify(ui.thread())));
        const retry = ui.rerollBubbleAt(3);
        await flush();
        assert.equal(JSON.parse(ui.requests[1].body).messages.find(m=>m.role==='user').content, input);
        ui.requests[1].resolve(new Response(sse('<msg>晚安</msg>')));
        await retry;
        assert.deepEqual(ui.errors, []);
    });
}

test('a hidden photo is never fetched or attached, even after stopping and retrying', async t => {
    const ui = setup(t);
    ui.settings.autoReplyEnabled = false;
    ui.queuePhoto(photoPath(1));
    const random = t.mock.method(Math, 'random', () => 0);
    ui.recallBubbleAt(0);
    random.mock.restore();
    ui.tick(9000);
    assert.equal(ui.requests.length, 0);
    for (const i of [0, 1]) {
        const done = ui.requestModelReply();
        await flush();
        const req = ui.requests[i];
        assert.notEqual(req.url, photoPath(1));
        assert.doesNotMatch(req.body, /image_url|photo_memory|base64/);
        assert.equal(JSON.parse(req.body).messages.find(m=>m.role==='user').content, '用户撤回了一条消息');
        if (!i) {
            ui.button.click();
            assert.equal(req.signal.aborted, true);
            req.reject(req.signal.reason);
        } else req.resolve(new Response(sse('<msg>嗯？</msg>')));
        await done;
    }
    assert.deepEqual(ui.errors, []);
});

for (const mode of ['st', 'custom']) {
    test(mode + ' sends the edited payment rule only while its preset entry is enabled', async t => {
        const ui = setup(t, mode);
        const preset = JSON.parse(readFileSync(new URL('../预设/口袋小手机预设-v1.2.json', import.meta.url)));
        const id = 'pp_phone_wallet';
        const entry = preset.prompts.find(p => p.identifier === id);
        const row = preset.prompt_order[1].order.find(p => p.identifier === id);
        const original = entry.content;
        const own = '测试规则 <转账>1</转账>';
        ui.preset.prompts.push(entry);
        ui.preset.prompt_order[0].order.unshift(row);
        for (const [index, expected] of [original, own, null, own].entries()) {
            if (index === 1) entry.content = own;
            row.enabled = expected !== null;
            ui.type('你好' + index);
            const done = ui.requestModelReply();
            await flush();
            const request = ui.requests[index];
            const text = JSON.parse(request.body).messages.map(m => m.content).join('\n');
            assert.equal(text.split(original).length - 1, Number(expected === original));
            assert.equal(text.split(own).length - 1, Number(expected === own));
            request.resolve(new Response(sse('<msg>嗯</msg>')));
            await done;
        }
        assert.deepEqual(ui.errors, []);
    });

    test(mode + ' payment tags only create incoming offers, with no preset instruction and one receipt', async t => {
        const ui = setup(t, mode);
        ui.type('<转账>12</转账>');
        const done = ui.requestModelReply();
        await flush();
        const request = ui.requests[0];
        const messages = JSON.parse(request.body).messages;
        assert.deepEqual(messages, [{role:'user', content:'<转账>12</转账>'}]);
        request.stream();
        request.write(sse('<红包>5'));
        await flush();
        assert.ok(!ui.thread().some(m => m.payment));
        request.write(sse('2.13 生日快乐</红包>') + 'data: [DONE]\n\n');
        await done;
        assert.equal(ui.thread().length, 2);
        assert.equal(ui.thread()[0].payment, undefined);
        const gift = ui.thread()[1];
        assert.ok(Wallet.validPayment(gift.payment));
        assert.equal(gift.payment.cents, 5213);
        assert.equal(ui.settings.wallet.length, 0);
        assert.match(ui.html(), /pp-pay-card/);
        assert.equal(Wallet.acceptPayment(ui.settings.wallet, gift, 'char:A', 'Alice'), '');
        const retry = ui.rerollBubbleAt(0);
        await flush();
        assert.equal(ui.requests.length, 1);
        await retry;
        assert.ok(Wallet.acceptPayment(ui.settings.wallet, gift, 'char:A', 'Alice'));
        assert.equal(Wallet.walletBalance(ui.settings.wallet), 5213);
        assert.deepEqual(ui.errors, []);
    });
}

for (const mode of ['st', 'custom']) {
    test(mode + ' wallet actions wait for the next user input in their own thread and are delivered once', async t => {
        const ui = setup(t, mode);
        const gift = {role:'char', text:'红包', payment:{id:'gift', kind:'packet', cents:1314, note:''}};
        const transfer = {role:'char', text:'转账', payment:{id:'offer', kind:'transfer', cents:2000, note:''}};
        const thread = ui.thread();
        thread.push(gift,transfer);
        const act = (m,action) => Wallet.actOnPayment(ui.settings.wallet, thread, m, 'char:A', 'Alice', action, 'refund');
        assert.equal(act(gift,'claim'),'');
        assert.equal(act(transfer,'reject'),'');
        ui.renderMessages();
        assert.match(ui.html(), /pp-pay-notice[^>]*>你已领取了红包。/);
        ui.tick(10000);
        assert.equal(ui.requests.length,0);
        const send = async (text, expected, during) => {
            ui.type(text);
            const done = ui.requestModelReply();
            await flush();
            const req = ui.requests.at(-1);
            assert.deepEqual(JSON.parse(req.body).messages, [{role:'user',content:expected}]);
            during?.();
            req.resolve(new Response(sse('<msg>好</msg>')));
            await done;
        };
        ui.useThread([]);
        await send('其他窗口', '其他窗口');
        ui.useThread(thread);
        await send('收到啦', '收到啦\n【用户已领取了你发来的红包（¥13.14）。】\n【用户已拒收了你发来的转账（¥20.00）。】', () => {
            assert.equal(act(gift,'refund'),'');
        });
        await send('又退回去了', '又退回去了\n【用户已退回了你发来的红包（¥13.14）。】');
        await send('晚安', '晚安');
        assert.deepEqual(ui.errors,[]);
    });
}

test('a failed generation keeps the payment update through reload and retry', async t => {
    const ui = setup(t, 'custom');
    const gift = {role:'char', text:'转账', payment:{id:'gift', kind:'transfer', cents:100, note:''}};
    ui.thread().push(gift);
    assert.equal(Wallet.actOnPayment(ui.settings.wallet,ui.thread(),gift,'char:A','Alice','claim'),'');
    ui.type('谢谢');
    const first=ui.requestModelReply();
    await flush();
    ui.requests[0].resolve(new Response('offline', {status:503}));
    await first;
    ui.useThread(JSON.parse(JSON.stringify(ui.thread())));
    const retry=ui.requestModelReply();
    await flush();
    for (const req of ui.requests) assert.equal(JSON.parse(req.body).messages[0].content,'谢谢\n【用户已领取了你发来的转账（¥1.00）。】');
    ui.requests[1].resolve(new Response(sse('<msg>好的</msg>')));
    await retry;
    assert.ok(ui.thread()[1].paymentNotice.delivered);
});

test('custom chat follows live generation settings and never sends unrelated preset data',async t=>{
    const ui=setup(t,'custom');
    const cfg=ui.preset;
    Object.assign(cfg,{
        temp_openai:0,temperature:1.6,top_p_openai:0.91,top_k_openai:0,top_a_openai:0.1,min_p_openai:0.04,
        freq_pen_openai:-0.2,pres_pen_openai:0,repetition_penalty_openai:1.16,openai_max_tokens:8234,
        reasoning_effort:'high',show_thoughts:false,stream_openai:false,seed:0,n:2,verbosity:'low',
        request_images:true,request_image_resolution:'2K',request_image_aspect_ratio:'3:2',enable_web_search:true,
        proxy_password:'unrelated',custom_include_headers:'unrelated',openai_max_context:123456,
    });
    const before=structuredClone(cfg);
    ui.type('first');
    const done=ui.requestModelReply();
    await flush();
    const {messages,...params}=JSON.parse(ui.requests[0].body);
    assert.equal(messages[0].content,'first');
    assert.deepEqual(params,{
        model:'test',temperature:0,top_p:0.91,top_k:0,top_a:0.1,min_p:0.04,frequency_penalty:-0.2,
        presence_penalty:0,repetition_penalty:1.16,max_tokens:8234,reasoning_effort:'high',
        include_reasoning:false,stream:false,seed:0,n:2,verbosity:'low',enable_web_search:true,
        request_images:true,request_image_resolution:'2K',request_image_aspect_ratio:'3:2',
    });
    ui.requests[0].resolve(Response.json({choices:[{message:{content:'<msg>A</msg>'}},{message:{content:'<msg>B</msg>'}}]}));
    await done;
    assert.deepEqual(cfg,before);
    assert.equal(ui.thread().at(-1).text,'A');
    Object.assign(cfg,{temp_openai:1.05,stream_openai:true,reasoning_effort:'auto',verbosity:'auto',seed:-1});
    const redo=ui.rerollBubbleAt(1);
    await flush();
    const newParams=JSON.parse(ui.requests[1].body);
    assert.equal(newParams.temperature,1.05);
    assert.equal(newParams.stream,true);
    for(const key of ['seed','verbosity','reasoning_effort'])assert.ok(!Object.hasOwn(newParams,key));
    ui.requests[1].resolve(new Response('data: {"choices":[{"index":1,"delta":{"content":"<msg>ignored</msg>"}}]}\n\n'+sse('<msg>new</msg>')));
    await redo;
    assert.deepEqual(ui.thread().map(m=>m.text),['first','new']);
});

for(const mode of ['chat','custom'])test('compression inherits each preset and stores only sparse overrides, '+mode,async t=>{
    const ui=setup(t,'custom');
    Object.assign(ui.settings,{memoryApiMode:mode,memoryApiUrl:'https://memory.example/v1',memoryApiKey:'own',memoryApiModel:'other'});
    const cfg=ui.preset;
    const ask=async()=>{
        const pending=ui.generateViaMemoryModel('summarize only');
        await flush();
        const req=ui.requests.at(-1);
        const body=JSON.parse(req.body);
        assert.deepEqual(body.messages,[{role:'user',content:'summarize only'}]);
        assert.equal(body.model,mode==='custom'?'other':'test');
        req.resolve(Response.json({choices:[{message:{content:'summary'}}]}));
        assert.equal(await pending,'summary');
        return [body.temperature,body.max_tokens,body.reasoning_effort,body.top_p,body.stream];
    };
    Object.assign(cfg,{temp_openai:1.2,openai_max_tokens:12000,reasoning_effort:'low',top_p_openai:0.5,stream_openai:true});
    assert.deepEqual(await ask(),[1.2,12000,'low',0.5,true]);
    ui.settings.memoryGeneration={temperature:0,max_tokens:7000,stream:false,reasoning_effort:'high'};
    assert.deepEqual(await ask(),[0,7000,'high',0.5,false]);
    Object.assign(cfg,{top_p_openai:0.74,temp_openai:0.25});
    assert.deepEqual(await ask(),[0,7000,'high',0.74,false]);
    assert.equal(cfg.temp_openai,0.25);
    ui.settings.memoryGeneration={};
    assert.deepEqual(await ask(),[0.25,12000,'low',0.74,true]);
});

test('a separate memory endpoint cannot inherit chat credentials from another URL',async t=>{
    const ui=setup(t,'custom');
    Object.assign(ui.settings,{memoryApiMode:'custom',memoryApiUrl:'https://memory.invalid/v1',memoryApiKey:''});
    await assert.rejects(ui.generateViaMemoryModel('summary'),/API Key/);
    assert.equal(ui.requests.length,0);
});

test('native compression applies only edited generation fields and leaves Tavern settings intact',async t=>{
    const ui=setup(t);
    const live={temp_openai:1.2,top_p_openai:0.7,reasoning_effort:'low',stream_openai:true,openai_max_tokens:1222,n:1};
    Object.assign(ui.preset,live);
    ui.settings.memoryGeneration={temperature:0,reasoning_effort:'high',stream:false,max_tokens:7234,n:2};
    const pending=ui.generateViaMemoryModel('summary');
    await flush();
    const [settings,,type]=ui.build.mock.calls[0].arguments;
    assert.deepEqual(settings,{...live,temp_openai:0,reasoning_effort:'high',stream_openai:false,openai_max_tokens:7234,n:2});
    assert.equal(type,'normal');
    assert.equal(JSON.parse(ui.requests[0].body).stream,false);
    ui.requests[0].resolve(Response.json({choices:[{message:{content:'ok'}}]}));
    assert.equal(await pending,'ok');
    assert.deepEqual(ui.ctx.chatCompletionSettings,{});
});

test('custom chat passes resolved generation controls, preserving explicit non-v1 routes',async t=>{
    const ui=setup(t,'custom');
    ui.settings.apiUrl='https://demo.invalid/compat/chat/completions';
    const native={stop:['END'],logit_bias:{123:0.5},logprobs:3,tools:[{type:'function',function:{name:'sample'}}],
        tool_choice:'auto',proxy_password:'omit',temperature:0.4,max_tokens:4096};
    ui.build.mock.mockImplementation(async()=>({generate_data:native}));
    const pending=ui.generateViaMemoryModel('summary');
    await flush();
    assert.equal(ui.requests[0].url,ui.settings.apiUrl);
    const {model,messages,...params}=JSON.parse(ui.requests[0].body);
    assert.deepEqual(params,{stop:native.stop,logit_bias:native.logit_bias,logprobs:true,top_logprobs:3,
        tools:native.tools,tool_choice:'auto'});
    ui.requests[0].resolve(Response.json({choices:[{message:{content:'ok'}}]}));
    assert.equal(await pending,'ok');
});

test('local proxy keeps all sampling fields and OpenRouter effort independent of showing thoughts',async t=>{
    const ui=setup(t,'custom');
    ui.doc.location=new URL('http://127.0.0.1:8000');
    ui.ctx.getRequestHeaders=()=>({});
    ui.settings.apiUrl='https://test.invalid/openrouter/api/v1';
    Object.assign(ui.preset,{temp_openai:0.37,show_thoughts:false,reasoning_effort:'high',
        top_a_openai:0.4,top_k_openai:27,min_p_openai:0.02,stream_openai:false,enable_web_search:true});
    const done=ui.generateViaMemoryModel('summary');
    await flush();
    const data=JSON.parse(ui.requests[0].body);
    assert.equal(data.chat_completion_source,'custom');
    assert.equal(data.custom_url,ui.settings.apiUrl);
    assert.deepEqual(JSON.parse(data.custom_include_headers),{Authorization:'Bearer test'});
    const extras=JSON.parse(data.custom_include_body);
    assert.deepEqual(extras.reasoning,{effort:'high',exclude:true});
    assert.deepEqual(extras.plugins,[{id:'web'}]);
    assert.equal(extras.top_a,0.4);
    assert.equal(extras.min_p,0.02);
    assert.equal(data.top_k,27);
    assert.equal(data.temperature,0.37);
    assert.equal(data.stream,false);
    assert.ok(!Object.hasOwn(extras,'messages'));
    ui.requests[0].resolve(Response.json({choices:[{message:{content:'ok'}}]}));
    await done;
});

test('heart and reading have separate toggles and never enter the SMS transcript', async t => {
    const ui = setup(t);
    ui.type('等多久啦');
    ui.button.click();
    ui.tick(5000);
    await flush();
    ui.requests[0].resolve(new Response(sse('<thinking>解读内容</thinking><心理话>其实很想你</心理话><msg>刚到</msg>')));
    await flush();
    const m = ui.thread().at(-1);
    assert.equal(m.heart,'其实很想你');
    assert.equal(m.thinking,'解读内容');
    assert.equal(m.text,'刚到');
    assert.doesNotMatch(ui.formatPhoneThreadPlainTranscript(),/其实很想你|解读内容/);
    assert.match(ui.html(),/data-think-toggle="thinking"[\s\S]*data-think-toggle="heart"/);
    assert.doesNotMatch(ui.html(),/其实很想你|解读内容/);
    const body={}, classList={toggle(){}};
    const panel={classList,hidden:true,querySelector:()=>body,getBoundingClientRect:()=>({top:30,height:40})};
    const button={classList,dataset:{thinkToggle:'heart'},closest:()=>({dataset:{idx:'1'},querySelector:s=>s.includes('heart')?panel:null}),
        setAttribute(){},getBoundingClientRect:()=>({top:20})};
    const box={scrollTop:100,getBoundingClientRect:()=>({bottom:600})};
    ui.toggleMessageThinking(box,button);
    assert.equal(body.textContent,m.heart);
    assert(!m.thinkingOpen);
    assert.equal(box.scrollTop,100);
});

test('sending typed speech keeps the user role, transcript and voice bubble across export', t => {
    const ui = setup(t);
    ui.settings.autoReplyEnabled = false;
    const field = ui.doc.getElementById;
    ui.type('原草稿');
    ui.doc.querySelector('.pp-voice-attach').click();
    const editor = field('pp-user-voice-text');
    const send = field('pp-modal-ok');
    assert.equal(editor.value, '原草稿');
    editor.value = '  ';
    editor.input();
    assert.equal(send.disabled, true);
    send.onclick();
    assert.equal(ui.thread().length, 0);

    editor.value = '你好（小声）<3';
    editor.compositionstart();
    send.onclick();
    assert.equal(ui.thread().length, 0);
    editor.compositionend();
    send.onclick();
    const [message] = ui.thread();
    assert.equal(ui.input.value, '');
    assert.equal(message.role, 'user');
    assert.ok(message.pending && message.typedVoice);
    assert.equal(rules.messageContent(message), '[语音] 你好（小声）<3');
    assert.match(ui.html(), /pp-role-user/);
    assert.match(ui.html(), /class="pp-user-voice" data-media-act="expand"/);
    assert.doesNotMatch(ui.html(), /data-media-act="play"|你好/);
    assert.equal(ui.requests.length, 0);
    const saved = exportThread({ title:'对话', messages:[message] }, 'A');
    assert.deepEqual(importThread(saved, 'copy').messages, [message]);
});

for(const mode of ['st','custom'])test(mode+' clock is opt-in and transient, once per batched exchange',async t=>{
    const ui=setup(t,mode);
    const toggle=ui.doc.getElementById('pp-real-time');
    assert.equal(toggle.checked,false);
    t.mock.timers.setTime(new Date(2026,3,6,9,7,12).getTime());
    toggle.change({target:{checked:true}});
    const rows=[{role:'char',text:'早安',ts:Date.now()-3600000},
        {role:'user',text:'早',ts:Date.now()-5000,pending:true},{role:'user',text:'在吗',ts:Date.now(),pending:true}];
    ui.useThread(rows);
    const done=ui.requestModelReply();
    await flush();
    const {messages}=JSON.parse(ui.requests[0].body);
    assert.deepEqual(messages,[{role:'user',content:'[2026-04-06 周一 09:07] 早\n在吗'}]);
    ui.requests[0].resolve(new Response(sse('<msg>来了</msg>')));
    await done;
    assert.doesNotMatch(JSON.stringify(rows)+ui.formatPhoneThreadPlainTranscript(),/用户本地时间|已过1小时|09:07/);
    toggle.change({target:{checked:false}});
    ui.type('几点啦');
    const off=ui.requestModelReply();
    await flush();
    assert.doesNotMatch(ui.requests[1].body,/用户本地时间|09:07/);
    ui.requests[1].resolve(new Response(sse('<msg>看一下</msg>')));
    await off;
    assert.deepEqual(ui.errors,[]);
});

test('native fallback reuses the original clock without duplicates even across midnight',async t=>{
    const ui=setup(t);
    ui.settings.realTimeAwareness=true;
    t.mock.timers.setTime(new Date(2025,11,31,23,59,58).getTime());
    ui.type('晚安');
    const done=ui.requestModelReply();
    await flush();
    ui.tick(3000);
    ui.requests[0].reject(new Error('stream failure'));
    await flush();
    const chat=JSON.parse(ui.requests[1].body).messages;
    ui.requests[1].resolve(Response.json({choices:[{message:{content:'<msg>晚安</msg>'}}]}));
    await done;
    assert.deepEqual(chat,JSON.parse(ui.requests[0].body).messages);
    assert.deepEqual(chat,[{role:'user',content:'[2025-12-31 周三 23:59] 晚安'}]);
});
