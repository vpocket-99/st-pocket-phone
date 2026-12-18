import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createIdleReply } from '../conversation.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const load = new Function('document', 'window', 'createIdleReply', 'getContext', 'fetch', 'toastr', 'Option',
    source.slice(source.indexOf('const MODULE_NAME'), source.indexOf('jQuery(async () => {')) +
    'return { fetchCustomApi, fetchModelsFromCustomEndpoint, refreshPocketModelList };');

const base = 'https://gateway.example/api/v1';
function setup(fetch, origin = 'http://127.0.0.1:8000') {
    const warnings = [];
    const button = { setAttribute() {}, removeAttribute() {}, querySelector: () => null };
    const key = { value: 'test-token' };
    const select = { options: [], replaceChildren() { this.options = []; }, add(o) { this.options.push(o.value); } };
    const fields = {
        'pp-chat-source': { value: 'custom' },
        'pp-inline-api-url': { value: base + '/chat/completions/' },
        'pp-inline-api-key': key,
        'pp-inline-api-model': { value: 'selected', parentElement: {} },
        'pp-inline-api-model-select': select,
        'pp-refresh-models': button,
    };
    const api = load({ addEventListener() {}, getElementById: id => fields[id] },
        { addEventListener() {}, location: new URL(origin) }, createIdleReply,
        () => ({ getRequestHeaders: () => ({ 'X-CSRF-Token': 'local' }) }), fetch,
        { warning: msg => warnings.push(msg) }, class Option { constructor(_, value) { this.value = value; } });
    return { ...api, button, key, select, warnings, refresh: () => api.refreshPocketModelList({ silent: false }) };
}

test('local Tavern refreshes using the current form credentials and keeps the selected ID', async () => {
    const calls = [];
    const phone = setup(async (path, init) => {
        calls.push([path, init]);
        return Response.json({ data: [{ id: 'first' }, 'first', { name: 'second' }, {}] });
    });
    phone.key.value = ' Bearer form-token ';
    await phone.refresh();
    assert.equal(calls.length, 1);
    const [[path, init]] = calls;
    assert.equal(path, '/api/backends/chat-completions/status');
    assert.equal(init.method, 'POST');
    assert.deepEqual(init.headers, { 'X-CSRF-Token': 'local' });
    assert.deepEqual(JSON.parse(init.body), {
        chat_completion_source: 'openai', reverse_proxy: base, proxy_password: 'form-token',
    });
    assert.deepEqual(phone.select.options, ['', 'first', 'second', 'selected', '__manual__']);
    assert.equal(phone.select.value, 'selected');
    assert.deepEqual(phone.warnings, []);
});

test('a failed status response does not echo upstream content or discard a usable list', async () => {
    const replies = [{ models: ['a'] }, { error: true, message: 'test-token' }, { data: [] }];
    const phone = setup(async () => Response.json(replies.shift()));
    await phone.refresh();
    await phone.refresh();
    await phone.refresh();
    assert.deepEqual(phone.select.options, ['', 'a', 'selected', '__manual__']);
    assert.equal(phone.warnings.length, 2);
    assert.doesNotMatch(phone.warnings.join(' '), /test-token/);
    assert.equal(phone.button.disabled, false);
});

test('a response for an edited key cannot populate the picker', async () => {
    let resolve;
    const phone = setup(() => new Promise(done => { resolve = done; }));
    const pending = phone.refresh();
    assert.equal(phone.button.disabled, true);
    phone.key.value = 'changed';
    resolve(Response.json({ data: [{ id: 'stale' }] }));
    await pending;
    assert.deepEqual(phone.select.options, []);
    assert.equal(phone.button.disabled, false);
});

test('keyless and remote connections do not use the local Tavern credentials', async () => {
    const calls = [];
    const fetch = async (path, init) => {
        calls.push([path, init]);
        return new Response(null, { status: 401 });
    };
    await assert.rejects(setup(fetch).fetchModelsFromCustomEndpoint(base + '/models', ''), /401/);
    await assert.rejects(setup(fetch, 'https://remote.example').fetchModelsFromCustomEndpoint(base, 'own'), /401/);
    assert.deepEqual(calls.map(([path, init]) => [path, init.method, init.headers.Authorization]), [
        [base + '/models', 'GET', undefined], [base + '/models', 'GET', 'Bearer own'],
    ]);
});

test('one streaming request forwards the abort signal and is never retried on failure', async () => {
    const calls = [];
    const phone = setup(async (path, init) => {
        calls.push([path, init]);
        throw new Error('disconnected');
    });
    const { signal } = new AbortController();
    const payload = { model: 'id', messages: [], stream: true };
    await assert.rejects(phone.fetchCustomApi(base + '/models', 'own', payload, signal), /disconnected/);
    assert.equal(calls.length, 1);
    const [[path, init]] = calls;
    assert.equal(path, '/api/backends/chat-completions/generate');
    assert.equal(init.signal, signal);
    assert.deepEqual(JSON.parse(init.body), {
        ...payload, reverse_proxy: base, proxy_password: 'own', chat_completion_source: 'openai',
    });
});
