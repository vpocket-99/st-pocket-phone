import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createIdleReply } from '../conversation.js';
import { bindBubbleDrag, floatingBubble } from '../phone-ui.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const load = new Function('document', 'window', 'extension_settings', 'createIdleReply', 'floatingBubble', 'saveSettingsDebounced',
    source.slice(source.indexOf('const MODULE_NAME'), source.indexOf('jQuery(async () => {')) + `
    ensureUi = () => {};
    bindSettingsUi();
    refreshFab();
    return { settings: getSettings(), refreshFab };`);

function setup(settings = {}) {
    const elements = {};
    const doc = {
        addEventListener() {},
        getElementById(id) {
            return elements[id] ??= { dataset: {}, addEventListener(type, handler) { this[type] = handler; } };
        },
    };
    const api = load(doc, doc, { 'st-pocket-phone': settings }, createIdleReply, floatingBubble, () => {});
    return { ...api, fab: elements['pocket-phone-fab'], preview: elements.pocket_phone_fab_preview,
        toggle: elements.pocket_phone_show_fab, enabled: elements.pocket_phone_enabled };
}

test('the bubble defaults on, respects both controls and remembers an explicit opt-out', () => {
    const { toggle, fab, enabled, settings } = setup();
    assert.equal(toggle.checked, true);
    assert.equal(fab.hidden, false);
    enabled.input({target:{checked:false}});
    assert.equal(fab.hidden, true);
    enabled.input({target:{checked:true}});
    assert.equal(fab.hidden, false);
    toggle.input({target:{checked:false}});
    assert.equal(fab.hidden, true);
    assert.equal(setup(settings).toggle.checked, false);
    assert.equal(setup(settings).fab.hidden, true);
});

test('all six floating shortcuts and their settings previews share the same phone symbol', () => {
    const { settings, refreshFab, fab, preview } = setup();
    settings.phoneAppearance = { ink:{color:'#C37589'}, garden:{fabric:'sage'} };
    const drawings = new Set();
    for (const id of ['ink','mint','bunny-post','cherry-tea','mono','garden']) {
        settings.phoneTheme = id;
        refreshFab();
        assert.equal(fab.innerHTML, preview.innerHTML);
        assert.ok(fab.innerHTML.includes('data-theme="' + id + '"'));
        drawings.add(fab.innerHTML.match(/<svg.*<\/svg>/s)[0]);
    }
    assert.equal(drawings.size, 1);
    assert.match([...drawings][0], /<rect .*rx=/);
    assert.match(fab.innerHTML, /data-garden-color="sage"/);
    assert.match(floatingBubble({phoneAppearance: settings.phoneAppearance}).html, /--pp-pen:#c37589/);
    assert.deepEqual(floatingBubble({ phoneTheme:'missing' }), floatingBubble({}));
});

test('dragging suppresses its click but leaves normal taps and keyboard activation intact', t => {
    let saved;
    const storage = { getItem:()=>saved, setItem:(_,value)=>{ saved=value; } };
    const viewport = { documentElement: {clientWidth:352, clientHeight:652} };
    const bind = new Function('document', 'localStorage', 'return (' + bindBubbleDrag + ')')(viewport, storage);
    function makeButton() {
        const props = {};
        const classes = new Set();
        const el = {
            props, addEventListener(type, fn) { this[type] = fn; },
            style:{setProperty(k,v){props[k]=v;}},
            classes, classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)},
            setPointerCapture(){}, getBoundingClientRect:()=>({left:200,top:300,width:52,height:52}),
        };
        bind(el);
        return el;
    }
    const el = makeButton();
    const press = { isPrimary:true, pointerId:1, button:0, clientX:220, clientY:320 };
    const click = { detail:1, stopImmediatePropagation:t.mock.fn() };
    assert.equal(el.classes.has('pp-positioned'), false);
    el.pointerdown(press);
    el.pointermove({...press,clientX:219});
    el.pointerup({...press,type:'pointerup'});
    el.click(click);
    assert.equal(click.stopImmediatePropagation.mock.callCount(), 0);
    assert.equal(saved, undefined);
    el.pointerdown(press);
    el.pointermove({...press,clientX:101,clientY:469});
    el.pointerup({...press,type:'pointerup',clientX:95,clientY:470});
    el.click(click);
    el.click({...click,detail:0});
    assert.equal(click.stopImmediatePropagation.mock.callCount(), 1);
    assert.deepEqual(JSON.parse(saved), {x:.25,y:.75});
    const restored = makeButton();
    assert.ok(restored.classes.has('pp-positioned'));
    assert.deepEqual(restored.props, el.props);

    // A quick drag can reach the edge before the first pointermove.
    for (const [clientX, x] of [[-20,0],[360,1]]) {
        for (const [clientY, y] of [[-20,0],[660,1]]) {
            el.pointerdown(press);
            el.pointerup({...press,type:'pointerup',clientX,clientY});
            assert.deepEqual(JSON.parse(saved), {x,y});
            assert.equal(el.classes.has('pp-dragging'), false);
        }
    }
    const touch = { detail:0, pointerType:'touch', stopImmediatePropagation:t.mock.fn() };
    el.click(touch);
    el.pointerdown(press);
    el.pointerup({...press,type:'pointerup'});
    el.click(touch);
    assert.equal(touch.stopImmediatePropagation.mock.callCount(), 1);
});

test('mobile drag range does not depend on the zero-height transformed Tavern root', () => {
    const css = readFileSync(new URL('../style.css',import.meta.url),'utf8');
    const fab = css.slice(css.indexOf('#pocket-phone-fab {'), css.indexOf('#pocket-phone-fab[hidden]'));
    assert.doesNotMatch(fab, /--pp-y-range:[^;]*100%/);
    assert.match(fab, /--pp-y-range:[^;]*100dvh/);
    assert.match(fab, /top: calc\(var\(--pp-y-range\) \* var\(--pp-fab-y\)\)/);
});
