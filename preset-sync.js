// The host is a read-only migration source, never the working copy.
import * as Generation from './generation.js';
import { hasPhoneSlots } from './preset-rules.js';

export function validPreset(p) {
    return Array.isArray(p?.prompts) && p.prompts.length > 0 && p.prompts.every(e =>
        typeof e?.identifier === 'string' && (e.content == null || typeof e.content === 'string'))
        && Array.isArray(p.prompt_order) && p.prompt_order.length > 0 && p.prompt_order.every(g =>
            Array.isArray(g?.order) && g.order.every(e => typeof e?.identifier === 'string'));
}

export function names(s, includeArchived = false) {
    return Object.keys(s.phonePresets || {}).filter(name => {
        const record = s.phonePresets[name];
        return (includeArchived || !record?.archived) && validPreset(record?.settings);
    });
}

export function uniqueName(store, base) {
    const used = new Set(Object.keys(store).map(n => n.normalize().toLowerCase()));
    let name = base;
    for (let i = 2; used.has(name.normalize().toLowerCase()) || name in Object.prototype; i++) name = base + ' ' + i;
    return name;
}

export function selectedOrder(record) {
    const orders = record.settings.prompt_order;
    return orders.find(g => String(g.character_id) === String(record.orderId ?? 100001)) || orders[0];
}

// Do not carry URLs, headers, model bindings or proxy secrets into the library.
// Preserve custom prompt properties, two independent orders and extension data.
export function portable(preset) {
    const out = structuredClone(preset);
    for (const key of Object.keys(out)) {
        if (key === 'openrouter_middleout' && ['auto','on','off'].includes(out[key])) continue;
        if (/^(?:chat_completion_source|custom_.*|reverse_proxy|proxy_password|openrouter_.*|vertexai_.*|azure_.*|.*_model|.*_models|.*_endpoint|.*_api_key|api_?key|show_external_models|bypass_status_check|bind_preset_to_connection|preset_settings_openai)$/i.test(key)) delete out[key];
    }
    return out;
}

export function add(s, name, settings, orderId) {
    name = uniqueName(s.phonePresets, name);
    s.phonePresets[name] = { name, savedAt: Date.now(), settings: portable(settings), orderId };
    s.phonePresetName = name;
    return name;
}

export function migrate(s, manager, bundle, defaultName, live) {
    if (s.independentPresets) return false;
    const list = manager?.getPresetList?.();
    if (!list?.preset_names || !Object.keys(list.preset_names).length) return false;
    const chosen = s.phonePresetName;
    const store = structuredClone(s.phonePresets || {});
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const [name, record] of Object.entries(store)) {
        if (!validPreset(record?.settings)) continue;
        record.settings = portable(record.settings);
        // Old versions could cache ordinary main-chat presets. Retain them
        // in backups without offering unusable entries in the phone picker.
        if (name !== chosen && !name.startsWith('📱') && !hasPhoneSlots(record.settings)) record.archived = true;
    }
    const available = Array.isArray(list.preset_names) ? list.preset_names : Object.keys(list.preset_names);
    for (const name of available) {
        if (typeof name !== 'string' || name in Object.prototype) continue;
        if (!name.startsWith('📱') && name !== '口袋小手机预设-v1' && name !== chosen && !Object.hasOwn(store, name)) continue;
        const original = manager.getCompletionPresetByName(name);
        if (!validPreset(original) || (!name.startsWith('📱') && name !== chosen && !hasPhoneSlots(original))) continue;
        const settings = portable(original);
        if (Object.hasOwn(store, name) && !same(store[name].settings, settings)) {
            const old = uniqueName(store, name + '（旧缓存）');
            store[old] = { ...store[name], name: old };
        }
        store[name] = { name, savedAt: Date.now(), settings };
        if (name === chosen && validPreset(live)) {
            // Save unsaved edits separately. Ignore projected switches when
            // deciding whether a second copy is needed.
            const copy = portable(live);
            const sequence = p => p.prompt_order.map(g => g.order.map(row => row.identifier));
            const changed = Object.keys(copy).some(k => k !== 'prompt_order' && copy[k] !== undefined && !same(copy[k],settings[k]));
            if (changed || !same(sequence(copy),sequence(settings))) {
                const extra = uniqueName(store, name + '（运行时）');
                store[extra] = { name: extra, savedAt: Date.now(), settings: copy };
            }
        }
    }
    if (!validPreset(store[chosen]?.settings) && !validPreset(store[defaultName]?.settings)) {
        if (!validPreset(bundle)) return false;
        store[defaultName] = { name: defaultName, savedAt: Date.now(), settings: portable(bundle) };
    }
    s.phonePresets = store;
    s.phonePresetName = validPreset(store[chosen]?.settings) ? chosen : defaultName;
    s.independentPresets = true;
    delete s.phoneSessionBorrowed;
    delete s.outsidePresetName;
    return true;
}

export function restore(s, data) {
    const store = s.phonePresets;
    const incoming = names(data, true);
    const reserved = { ...store, ...data.phonePresets };
    for (const name of incoming) {
        if (name in Object.prototype) continue;
        const record = data.phonePresets[name];
        const old = store[name];
        const settings = portable(record.settings);
        if (old && (JSON.stringify(old.settings) !== JSON.stringify(settings) || old.orderId !== record.orderId)) {
            const copy = uniqueName(reserved, name + '（导入前）');
            reserved[copy] = store[copy] = { ...old, name:copy };
        }
        store[name] = { ...record, name, settings };
        if (name !== data.phonePresetName && !name.startsWith('📱') && !hasPhoneSlots(settings)) store[name].archived = true;
    }
    const choices = names(s);
    if (choices.includes(data.phonePresetName)) s.phonePresetName = data.phonePresetName;
    else if (!choices.includes(s.phonePresetName) && choices.length) s.phonePresetName = choices[0];
    if (choices.length) s.independentPresets = true;
}

// Translate only generation fields into the host transport's live key names.
// The transport receives the current connection, never the main chat's prompts.
export function parameters(preset, connection = {}) {
    const out = Generation.withOverrides(connection, preset);
    for (const key of ['openai_max_context', 'max_context_unlocked', 'openrouter_middleout', 'inline_image_quality', 'function_calling', 'bias_preset_selected',
        'use_sysprompt', 'assistant_prefill', 'tool_reasoning_mode', 'tool_call_recurse_limit', 'media_inlining']) {
        if (Object.hasOwn(preset, key)) out[key] = preset[key];
    }
    return out;
}
