import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindPhonePresetEdits } from '../preset-sync.js';

const first = '📱 手改', second = '📱 另一个';
const save = '#completion_prompt_manager_popup_entry_form_save';
const update = '#update_oai_preset';
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
    const original = {
        prompts: ['main', 'custom', 'voice'].map(identifier => ({identifier, content: identifier})),
        prompt_order: [100000,100001].map(character_id => ({character_id,
            order:['main', 'custom', 'voice'].map(identifier => ({identifier, enabled:true}))})),
        temperature: 1, extensions: {other: 'unchanged'},
    };
    const presets = { [first]: structuredClone(original), [second]: structuredClone(original), main: structuredClone(original) };
    const storage = structuredClone(presets);
    const listeners = {}, events = {}, errors = [], saves = [], notices = [];
    let sort, selected = first, dropdown = 'custom';
    const live = structuredClone({...original, preset_settings_openai: first, temperature: 0.3, temporary: 'runtime'});
    const manager = {
        getSelectedPresetName: () => selected,
        getCompletionPresetByName: name => presets[name],
        async savePreset(name, body, options) {
            saves.push({name, body, options});
            await manager.block?.();
            storage[name] = body;
        },
    };
    const doc = {
        addEventListener(type, fn, capture = false) { (listeners[type] ??= []).push({fn,capture}); },
        getElementById: () => ({value:dropdown}),
    };
    doc.defaultView = doc;
    const types = {SETTINGS_UPDATED:'saved', OAI_PRESET_CHANGED_BEFORE:'before', OAI_PRESET_CHANGED_AFTER:'after'};
    const sync = bindPhonePresetEdits({
        doc, types, events: {on(type, fn) { events[type] = fn; }},
        getManager: () => manager, getLive: () => live, accept: name => name.startsWith('📱 '),
        getFullPreset: state => structuredClone({...state, temporary:undefined}),
        jquery: () => ({ on(event, selector, fn) { sort = fn; } }),
        onError: name => errors.push(name), onUpdated: name => notices.push(name),
    });
    function click(selector, id, hostHandler) {
        dropdown = id;
        const target = {
            id: selector.startsWith('#') ? selector.slice(1) : '',
            dataset: {pmPrompt:id, pmIdentifier:id},
            matches: q => q.split(', ').includes(selector),
            closest(q) { return this.matches(q) || q === '[data-pm-identifier]' ? this : null; },
        };
        let stopped = false;
        const event = {target, preventDefault() {}, stopImmediatePropagation() { stopped = true; }};
        for (const {fn,capture} of listeners.click) if (capture) fn(event);
        if (!stopped) {
            hostHandler?.();
            for (const {fn,capture} of listeners.click) if (!capture) fn(event);
        }
    }
    function choose(name) {
        selected = live.preset_settings_openai = name;
        events.before();
        Object.assign(live, structuredClone(presets[name]));
        events.after();
    }
    function edit(content) {
        click(save, 'custom', () => {live.prompts[1].content = content;});
    }
    return { manager, presets, storage, live, sync, listeners, click, edit, errors, notices, saves, choose, events, sort,
        exportNow: () => structuredClone(presets[selected]) };
}

test('entry save immediately reaches native export, reload and the correct named preset only', async () => {
    const t = fixture();
    t.live.prompt_order[1].order[2].enabled = false;
    t.live.prompts[0].content = 'stale main';
    t.edit('manual');
    const result = t.exportNow();
    assert.equal(result.prompts[1].content, 'manual');
    assert.equal(result.prompts[0].content, 'main');
    assert.equal(result.temperature, 1);
    assert.equal(result.temporary, undefined);
    assert.equal(result.prompt_order[1].order[2].enabled, true);
    t.choose(second);
    assert.equal(t.exportNow().prompts[1].content, 'custom');
    t.choose(first);
    assert.equal(t.live.prompts[1].content, 'manual');
    await tick();
    assert.deepEqual(t.storage[first], result);
    assert.deepEqual(t.saves.map(s=>s.options), [{skipUpdate:true}]);
});

test('a slow write, fast whole update, and another edit cannot complete out of order', async () => {
    const t = fixture();
    let release;
    t.manager.block = () => new Promise(resolve => { release = resolve; });
    t.edit('one');
    await tick();
    t.click(update, '', () => assert.fail('native concurrent POST'));
    t.edit('two');
    t.edit('three');
    assert.equal(t.exportNow().prompts[1].content, 'three');
    assert.equal(t.saves[0].body.prompts[1].content, 'one');
    await tick();
    assert.equal(t.saves.length, 1);
    delete t.manager.block;
    release();
    await tick();
    assert.equal(t.saves.length, 2);
    assert.equal(t.storage[first].temperature, 0.3);
    assert.equal(t.storage[first].prompts[1].content, 'three');
    assert.equal(t.sync.pending.size, 0);
});

test('full update and rapid export use the same snapshot even when selection changes', async () => {
    const t = fixture();
    t.live.prompts[0].content = 'full';
    t.click(update, '');
    const result = t.exportNow();
    t.choose(second);
    await tick();
    assert.equal(result.prompts[0].content, 'full');
    assert.deepEqual(t.storage[first], result);
    assert.equal(t.storage[second].prompts[0].content, 'main');
    assert.deepEqual(t.notices, [first]);
});

test('normal presets, settings events, transient states and a mismatched selector are never written', async () => {
    const t = fixture();
    t.events.before();
    t.edit('loading');
    t.events.after();
    t.live.preset_settings_openai = second;
    t.edit('wrong target');
    t.choose('main');
    t.edit('normal main');
    let native = false;
    t.click(update, '', () => { native = true; });
    t.events.saved();
    await tick();
    assert(native);
    assert.deepEqual(t.saves, []);
    assert.deepEqual(t.presets, t.storage);
});

test('detach and cancellation retain a definition, confirmed deletion cleans both orders before export', async () => {
    const t = fixture();
    t.click('.prompt-manager-detach-action', 'custom', () => t.live.prompt_order[1].order.splice(1,1));
    t.click('.completion_prompt_manager_footer .caution','custom');
    t.events.saved();
    const detached = t.exportNow();
    assert.equal(detached.prompts.length, 3);
    assert.deepEqual(detached.prompt_order.map(g=>g.order.length),[3,2]);
    t.click('.completion_prompt_manager_footer .caution','custom');
    t.live.prompts.splice(1,1);
    t.click('#export_oai_preset');
    await tick();
    for (const preset of [t.live, t.exportNow(), t.storage[first]]) {
        assert.equal(preset.prompts.length, 2);
        assert.deepEqual(preset.prompt_order.map(g=>g.order.length),[2,2]);
        assert(!JSON.stringify(preset).includes('custom'));
    }
});

test('new row, insert at top, toggle and sort preserve the inactive order and unrelated switches', async () => {
    const t = fixture();
    const rows = t.live.prompt_order[1].order;
    rows[2].enabled = false;
    t.click(save, 'extra', () => t.live.prompts.push({ identifier:'extra', content:'own' }));
    t.click('.completion_prompt_manager_footer .fa-chain','extra', () => rows.unshift({identifier:'extra',enabled:false}));
    t.click('.prompt-manager-toggle-action','extra', () => { rows[0].enabled = true; });
    assert.equal(t.exportNow().prompt_order[1].order[0].identifier, 'extra');
    t.sort();
    rows.reverse();
    await tick();
    const result = t.storage[first];
    assert.deepEqual(result.prompt_order[1].order.map(p=>p.identifier), ['voice','custom','main','extra']);
    assert(result.prompt_order[1].order.every(p=>p.enabled));
    assert.deepEqual(result.prompt_order[0], t.storage.main.prompt_order[0]);
    assert.equal(result.prompts.at(-1).content, 'own');
});

test('failed saves can still be exported and retried with the same text', async () => {
    const t = fixture();
    t.manager.block = () => { throw Error('offline'); };
    t.edit('keep');
    await tick();
    assert.equal(t.exportNow().prompts[1].content,'keep');
    assert.deepEqual(t.errors, [first]);
    assert.equal(t.storage[first].prompts[1].content, 'custom');
    delete t.manager.block;
    t.edit('keep');
    await tick();
    assert.equal(t.storage[first].prompts[1].content,'keep');
    assert.equal(t.sync.pending.size, 0);
});

test('leaving an editor open cannot send its text to another phone preset', async () => {
    const t = fixture();
    t.click('.prompt-manager-edit-action','custom');
    t.choose(second);
    t.edit('do not transfer');
    await tick();
    assert.equal(t.live.prompts[1].content,'custom');
    assert.deepEqual(t.saves, []);
    t.click('.prompt-manager-edit-action','custom');
    t.edit('correct');
    await tick();
    assert.equal(t.storage[second].prompts[1].content,'correct');
});
