// SillyTavern edits chatCompletionSettings, but exports and reloads the named
// preset. Mirror explicit edits only. Generations also modify live prompt_order.
export function bindPhonePresetEdits({
    doc, getManager, getLive, accept, events, types, jquery, onError, onChange,
    getFullPreset, onUpdated, onRemove, onWrongPreset, allowToggle, saveSwitch,
}) {
    const pending = new Map();
    const failed = new Set();
    let switching = 0;
    let deletion;
    let editor;

    function current() {
        if (switching) return;
        const manager = getManager();
        const name = manager?.getSelectedPresetName?.();
        if (!name || !accept(name)) return;
        const live = getLive();
        if (live?.preset_settings_openai !== name || !Array.isArray(live.prompts)) return;
        const saved = manager.getCompletionPresetByName?.(name);
        if (!Array.isArray(saved?.prompts)) return;
        return { manager, name, saved, live };
    }

    // Publish synchronously for an immediate native export or preset switch.
    // Each subsequent request starts after the previous write has finished.
    function write({ manager, name, saved }, full = false) {
        const prior = pending.get(name);
        const next = (prior || Promise.resolve()).then(async () => {
            try {
                if (pending.get(name) !== next || manager.getCompletionPresetByName(name) !== saved) return;
                await manager.savePreset(name, structuredClone(saved), { skipUpdate: true });
                failed.delete(name);
                if (full) onUpdated?.(name);
            } catch {
                failed.add(name);
                if (pending.get(name) === next) onError(name);
            } finally {
                if (pending.get(name) === next) pending.delete(name);
            }
        });
        pending.set(name, next);
        onChange?.(name, saved);
    }

    function edit(ctx, id) {
        const entry = ctx.live.prompts.find(p => p.identifier === id);
        if (!entry) return;
        const list = ctx.saved.prompts;
        const index = list.findIndex(p => p.identifier === id);
        if (!failed.has(ctx.name) && JSON.stringify(list[index]) === JSON.stringify(entry)) return;
        list[index < 0 ? list.length : index] = structuredClone(entry);
        write(ctx);
    }

    // Footer deletion is asynchronous. Wait for the host to actually remove
    // this exact definition. Detaching it from one order is a separate action.
    function checkDeletion() {
        if (!deletion) return;
        const { ctx, id, prompts } = deletion;
        if (prompts !== ctx.live.prompts || ctx.manager.getCompletionPresetByName(ctx.name) !== ctx.saved) {
            deletion = null;
            return;
        }
        if (prompts.some(p => p.identifier === id)) return;
        deletion = null;
        ctx.saved.prompts = ctx.saved.prompts.filter(p => p.identifier !== id);
        for (const settings of [ctx.live, ctx.saved]) {
            for (const group of settings.prompt_order || []) {
                group.order = group.order.filter(p => p?.identifier !== id);
            }
            onRemove?.(settings, id);
        }
        write(ctx);
    }

    function applyOrder(ctx, before, action, id) {
        const { live, saved } = ctx;
        let changed = false;
        for (const group of live.prompt_order || []) {
            const old = before.find(g => g.character_id === group.character_id)?.order;
            if (!old || JSON.stringify(old) === JSON.stringify(group.order)) continue;
            const target = saved.prompt_order?.find(g => g.character_id === group.character_id);
            if (!target) continue;
            const byId = new Map(target.order.map(row => [row.identifier, row]));
            const row = group.order.find(p => p?.identifier === id);
            if (action === 'toggle' && row && byId.has(id)) {
                const target = byId.get(id);
                if (!saveSwitch?.(row, target)) target.enabled = row.enabled;
            } else if (action === 'detach' && !row) {
                target.order = target.order.filter(p => p.identifier !== id);
            } else if (action === 'append' && row && !byId.has(id)) {
                const entry = live.prompts.find(p => p.identifier === id);
                if (!entry) continue;
                if (!saved.prompts.some(p => p.identifier === id)) saved.prompts.push(structuredClone(entry));
                target.order.splice(group.order.indexOf(row), 0, structuredClone(row));
            } else if (action === 'sort') {
                // Reorder existing rows without freezing automatic voice or language switches.
                const rows = group.order.map(p => byId.get(p?.identifier)).filter(Boolean);
                const moved = new Set(rows);
                let index = 0;
                target.order = target.order.map(p => moved.has(p) ? rows[index++] : p);
            } else continue;
            changed = true;
        }
        if (changed) write(ctx);
    }

    const captures = new WeakMap();
    doc.addEventListener('click', event => {
        checkDeletion();
        // Confirming the host's asynchronous delete dialog can precede its
        // debounced settings event by several seconds.
        if (deletion) setTimeout(checkDeletion, 0);
        if (event.target.closest?.('.prompt-manager-edit-action, .completion_prompt_manager_footer .fa-plus-square')) {
            editor = current()?.saved;
            return;
        }
        const button = event.target.closest?.('#completion_prompt_manager_popup_entry_form_save, ' +
            '.prompt-manager-toggle-action, .prompt-manager-detach-action, ' +
            '.completion_prompt_manager_footer .fa-chain, .completion_prompt_manager_footer .caution, #update_oai_preset');
        if (!button) return;
        const ctx = current();
        if (button.id === 'completion_prompt_manager_popup_entry_form_save' && editor && ctx?.saved !== editor) {
            event.preventDefault();
            event.stopImmediatePropagation();
            onWrongPreset?.();
            return;
        }
        if (!ctx) return;
        if (button.id === 'update_oai_preset') {
            // Use Tavern's serializer only for an explicit whole-preset update.
            // Queue it with per-entry saves so a slower POST cannot roll them back.
            if (!getFullPreset) return;
            const preset = getFullPreset(ctx.live);
            event.preventDefault();
            event.stopImmediatePropagation();
            Object.assign(ctx.saved, preset);
            write(ctx, true);
            return;
        }
        if (button.id === 'completion_prompt_manager_popup_entry_form_save') {
            const id = button.dataset.pmPrompt;
            editor = null;
            captures.set(event, () => edit(ctx, id));
            return;
        }
        const id = button.closest('[data-pm-identifier]')?.dataset.pmIdentifier
            || doc.getElementById('completion_prompt_manager_footer_append_prompt')?.value;
        if (!id) return;
        if (button.matches('.completion_prompt_manager_footer .caution')) {
            if (ctx.live.prompts.some(p => p.identifier === id)) deletion = { ctx, id, prompts: ctx.live.prompts };
            return;
        }
        const action = button.matches('.prompt-manager-toggle-action') ? 'toggle'
            : button.matches('.prompt-manager-detach-action') ? 'detach' : 'append';
        if (action === 'toggle' && allowToggle?.(id) === false) {
            event.preventDefault();
            event.stopImmediatePropagation();
            return;
        }
        const before = structuredClone(ctx.live.prompt_order || []);
        captures.set(event, () => applyOrder(ctx, before, action, id));
    }, true);
    doc.addEventListener('click', event => captures.get(event)?.());
    doc.addEventListener('focusout', event => {
        const id = /^(main|nsfw|jailbreak)_prompt_quick_edit_textarea$/.exec(event.target.id)?.[1];
        if (!id) return;
        const ctx = current();
        if (ctx) edit(ctx, id);
    });
    jquery?.(doc).on('sortupdate.pocketPhone', '#completion_prompt_manager_list', () => {
        const ctx = current();
        if (!ctx) return;
        const before = structuredClone(ctx.live.prompt_order || []);
        queueMicrotask(() => {
            if (current()?.saved === ctx.saved) applyOrder(ctx, before, 'sort');
        });
    });
    events.on(types.SETTINGS_UPDATED, checkDeletion);
    events.on(types.OAI_PRESET_CHANGED_BEFORE, () => {
        checkDeletion();
        deletion = null;
        switching++;
    });
    events.on(types.OAI_PRESET_CHANGED_AFTER, () => { switching = Math.max(0, switching - 1); });
    doc.defaultView?.addEventListener('beforeunload', event => {
        if (pending.size || failed.size) {
            event.preventDefault();
            event.returnValue = true;
        }
    });
    return { pending, checkDeletion };
}
