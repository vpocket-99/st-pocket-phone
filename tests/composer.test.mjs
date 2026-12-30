// Offline integration test. Load the actual extension in a stub of the
// SillyTavern environment. No chat files, network access or paid requests.
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../conversation.js';
import * as stickers from '../stickers.js';
import { chatDrawer, expressionIcon } from '../phone-ui.js';
import { icon as walletIcon } from '../wallet-ui.js';

function setup(t) {
    t.mock.timers.enable({apis:['Date','setTimeout']});
    const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
    const listeners = {};
    const input = { value:'', style:{}, focus() {}, addEventListener: (key,fn) => {listeners[key]=fn;} };
    const control = {addEventListener(){},classList:{remove(){}},setAttribute(){},querySelector(){return {};},append(){}};
    const doc = {
        createElement() { return {content:{firstElementChild:{remove(){}}}}; },
        addEventListener(key,fn) { listeners[key]=fn; },
        querySelector(sel) {
            if (sel.includes('.pp-modal-open')) return null;
            return sel === '#pocket-phone-input' ? input : control;
        },
        getElementById(id) {return this.querySelector('#'+id);},
    };
    const state = {characterId:0,characters:[{avatar:'A',name:'A'}],getCurrentChatId:()=> 'chat',name1:'Finn'};
    const calls=[];
    const deps = { ...rules, ...stickers };
    const load = new Function('document','window','getContext','extension_settings','saveSettingsDebounced','user_avatar','power_user','calls', ...Object.keys(deps),
        src.slice(src.indexOf('const MODULE_NAME'),src.indexOf('jQuery(async () => {')) + `
        persistThread = renderMessages = scrollMessagesToBottom = () => {};
        generateModelReply = async (texts) => {
            calls.push(texts);
            activeThread.forEach(m=>m.pending=false);
            activeThread.push({role:'char',text:'ok'});
        };
        bindComposer(document);
        boundCharacterKey = threadKey();
        useThread([]);
        return { addUserBubble, requestModelReply, useThread, quoteMessage, sendUserSticker, insertEmoji, renderBubbleInnerHtml,
           bindPanels: root => { composerPanels = bindComposerPanels(root); },
           settings:getSettings(), cancel:()=>idleReply.cancel(), thread:()=>activeThread };
        `);
    const api=load(doc,doc,()=>state,{},()=>{},'',{},calls,...Object.values(deps));
    const type=(text, isComposing=false)=>{ input.value=text; listeners.input({isComposing}); };
    return {api, type, doc, input, calls, listeners, tick:n=>t.mock.timers.tick(n)};
}

test('the composer drawer puts preset and offline controls on the first of two swipeable pages', () => {
    const html = chatDrawer(walletIcon);
    const items = [...html.matchAll(/data-quick="([^"]+)"><span>/g)].map(m => m[1]);
    assert.deepEqual(items, ['call','people','transfer','packet','packs','new-chat','memory','preset','offline','voice-id','wallet','toggle-multilang','chat-bg','more']);
    assert.equal(html.match(/class="pp-drawer-grid"/g).length, 2);
    assert.equal(html.match(/data-drawer-page=/g).length, 2);
    assert.match(html, /class="pp-drawer-grip"[^>]*><\/button>\s*<div class="pp-drawer-pages">/);
    assert.match(html, /data-quick="new-chat".*?窗口管理/s);
    assert.match(html, /data-quick="memory".*?记忆管理/s);
    const src = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /pp-window-bar|pp-window-select|pp-window-memory|pp-window-label/);
    assert.doesNotMatch(html, /undefined/);
});

test('emoji and shortcuts share the keyboard area, keep drafts paused and never open a dialog', t => {
    const { api, input, doc, type, calls, tick } = setup(t);
    const nodes = new Map();
    const find = selector => {
        if (selector === '#pocket-phone-input') return input;
        if (!nodes.has(selector)) nodes.set(selector, {
            hidden:true, dataset:{}, children:[], querySelector:find, querySelectorAll:()=>[],
            focus(){},
            setAttribute(name,value){this[name]=value;}, replaceChildren(){},
            addEventListener(name,handle){this[name]=handle;},
        });
        return nodes.get(selector);
    };
    const get = doc.getElementById.bind(doc);
    doc.getElementById = id => {
        assert.ok(!id.startsWith('pp-modal'), 'picking expressions must not touch the modal');
        return get(id);
    };
    input.blur = () => {};
    const pages = find('.pp-drawer-pages');
    pages.children = [0,1].map(() => ({append(button){this.last = button;}}));
    api.bindPanels(find('root'));
    const more = find('#pocket-phone-more');
    const drawer = find('#pp-chat-drawer');
    const picker = find('#pp-expressions');
    type('写到一半');
    tick(4000);
    more.click();
    assert.equal(drawer.hidden,false);
    assert.equal(find('[data-quick="offline"]').hidden, true);
    assert.equal(pages.children[0].last, find('[data-quick="more"]'));
    assert.equal(more['aria-expanded'],'true');
    tick(6000);
    find('.pp-expression-toggle').click();
    assert.ok(drawer.hidden && !picker.hidden);
    assert.equal(find('.pp-expression-toggle')['aria-expanded'],'true');
    assert.equal(more['aria-expanded'],'false');
    assert.equal(picker.dataset.kind,'emoji');
    tick(6000);
    assert.deepEqual(calls,[]);
    assert.equal(input.value,'写到一半');
    more.click();
    assert.ok(!drawer.hidden && picker.hidden);
    more.click();
    assert.ok(drawer.hidden && picker.hidden);
    tick(4999);
    assert.deepEqual(calls,[]);
    tick(1);
    assert.deepEqual(calls,[['写到一半']]);
    find('.pp-expression-toggle').click();
    doc.getElementById = get;
    api.useThread([]);
    assert.ok(drawer.hidden && picker.hidden);
    assert.equal(find('.pp-expression-toggle')['aria-expanded'],'false');
    assert.equal(more['aria-expanded'],'false');
});

test('each theme has its own expression icon and the picker respects its own opt-outs', ()=>{
    const icons = ['ink','mint','bunny-post','cherry-tea','garden','mono','line'].map(expressionIcon);
    assert.equal(new Set(icons).size, 7);
    assert.ok(icons.every(icon => icon.startsWith('<svg') && !icon.includes('undefined')));
    const packs = ['a','b'].map(name=>({name,items:[{meaning:'同名',url:'https://example.org/'+name}]}));
    assert.deepEqual(stickers.enabledStickerPacks(packs), packs);
    assert.deepEqual(stickers.enabledStickerPacks(packs,{disabledStickerPacks:['a']}),[packs[1]]);
    assert.deepEqual(stickers.enabledStickerPacks(packs,{disabledStickerPacks:['a','b']}),[]);
});

test('sticker snapshots stay on the user side and send a description with the quote, never a URL', t=>{
    const {api,type,tick,calls}=setup(t);
    api.quoteMessage({role:'char',text:'晚上好'});
    const item={meaning:'比心',url:'https://example.org/love.gif?a=1&b=2'};
    api.sendUserSticker(item);
    item.url='https://example.org/new.gif';
    const bubble=api.thread()[0];
    assert.equal(bubble.role,'user');
    assert.equal(rules.isReply(bubble),false);
    assert.equal(bubble.pending,true);
    assert.match(api.renderBubbleInnerHtml(bubble),/pp-sent-quote.*pp-sticker-image.*love.gif\?a=1&amp;b=2/);
    tick(4000);
    type('嘿嘿');
    tick(4999);
    assert.equal(calls.length,0);
    tick(1);
    assert.deepEqual(calls,[['Finn回复「晚上好」：[表情] 比心','嘿嘿']]);
});

test('manual sticker send leaves a quoted draft intact and rejects invalid images', t=>{
    const {api,type,tick,calls,input}=setup(t);
    api.settings.autoReplyEnabled=false;
    api.quoteMessage({role:'char',text:'要来吗'});
    type('我在路上');
    api.sendUserSticker({meaning:'坏图',url:'data:xxx'});
    assert.equal(api.thread().length,0);
    api.sendUserSticker({meaning:'挥手',url:'https://example.org/wave.png'});
    assert.equal(input.value,'我在路上');
    tick(7000);
    assert.deepEqual(calls,[]);
    api.addUserBubble();
    tick(50000);
    assert.deepEqual(calls,[]);
    api.requestModelReply();
    assert.deepEqual(calls,[['[表情] 挥手','Finn回复「要来吗」：我在路上']]);
});

test('Emoji replace the selection and multiple insertions restart the idle timer', t=>{
    const {api,type,tick,calls,input}=setup(t);
    input.setRangeText=function(text,start,end,mode){
        assert.equal(mode,'end');
        this.value=this.value.slice(0,start)+text+this.value.slice(end);
        this.selectionStart=this.selectionEnd=0; // Simulate a blurred mobile textarea.
    };
    input.setSelectionRange=function(start,end){this.selectionStart=start;this.selectionEnd=end;};
    type('你XX呀');
    input.selectionStart=1;
    input.selectionEnd=3;
    api.insertEmoji(input,'❤️‍🔥');
    tick(4700);
    api.insertEmoji(input,'😄');
    tick(4999);
    assert.deepEqual(calls,[]);
    assert.equal(input.value,'你❤️‍🔥😄呀');
    tick(1);
    assert.deepEqual(calls,[['你❤️‍🔥😄呀']]);
});

test('Chinese composition and Enter do not send unfinished text', t=>{
    const {type, calls, listeners, tick, api}=setup(t);
    type('草稿');
    listeners.compositionstart();
    type('草稿ni',true);
    listeners.keydown({key:'Enter',isComposing:true});
    tick(7000);
    assert.equal(calls.length,0);
    assert.equal(api.thread().length,0);
    type('草稿你',true);
    listeners.compositionend();
    tick(5000);
    assert.deepEqual(calls,[['草稿你']]);
});

test('quick send, quoted snapshot, unsent draft and manual send share one turn', t=>{
    const {api, type, tick, calls}=setup(t);
    const role={role:'voice',text:'[happy] 你好'};
    api.quoteMessage(role);
    role.text='edited';
    type('早');
    api.addUserBubble();
    tick(3000);
    type('去哪？');
    tick(4000);
    assert.equal(calls.length,0);
    api.requestModelReply();
    tick(10000);
    assert.deepEqual(calls,[['Finn回复「[语音] 你好」：早','去哪？']]);
    assert.equal(api.thread()[1].quote, undefined);
});

test('switch thread, leave page, cancel, disabled setting and empty input never send',t=>{
    const {api, type, tick, calls, doc, input, listeners}=setup(t);
    const first=api.thread();
    type('one');
    api.useThread([]);
    assert.equal(input.value,'');
    tick(6000);
    api.useThread(first);
    assert.equal(input.value,'one');
    tick(6000);
    type('two');doc.hidden=true;listeners.visibilitychange();doc.hidden=false;tick(6000);
    type('three');api.cancel();tick(6000);
    api.settings.autoReplyEnabled=false;type('four');tick(6000);
    api.settings.autoReplyEnabled=true;type('five');type('   ');tick(6000);
    assert.deepEqual(calls,[]);
});

test('custom interval combines two queued bubbles and resets after input',t=>{
    const {api, type, tick, calls}=setup(t);
    api.settings.autoReplySeconds=2;
    type('A');api.addUserBubble();tick(1900);
    type('B');api.addUserBubble();tick(1999);
    assert.equal(calls.length,0);
    tick(1);tick(20000);
    assert.deepEqual(calls,[['A','B']]);
});

test('mobile keydown, beforeinput and candidate selection interrupt the deadline before input commits', t=>{
    const {type, calls, listeners, tick}=setup(t);
    type('第');
    tick(4999);
    listeners.keydown({keyCode:229});
    tick(7000);
    assert.deepEqual(calls,[]);
    type('第一');
    tick(4999);
    listeners.beforeinput({inputType:'insertText'});
    tick(200);
    type('第一句');
    tick(4999);
    listeners.compositionupdate();
    tick(6000);
    assert.deepEqual(calls,[]);
    listeners.compositionend();
    tick(4999);
    assert.deepEqual(calls,[]);
    tick(1);
    assert.deepEqual(calls,[['第一句']]);
});

test('quiet time restarts if a mobile edit is visible before the input event', t=>{
    const {type, input, calls, listeners, tick}=setup(t);
    type('还');
    tick(4800);
    listeners.pointerdown();
    tick(4999);
    input.value='还在打字';
    tick(1);
    tick(4999);
    assert.deepEqual(calls,[]);
    tick(1);
    assert.deepEqual(calls,[['还在打字']]);
});

test('quoting a sent bubble includes its own author and does not nest earlier quotes', t=>{
    const {api, type}=setup(t);
    api.quoteMessage({role:'user', text:'自己的话', quote:{text:'更早的引用'}});
    type('补充');
    api.addUserBubble();
    assert.deepEqual(api.thread()[0].quote,{name:'Finn',user:'Finn',text:'自己的话'});
});
