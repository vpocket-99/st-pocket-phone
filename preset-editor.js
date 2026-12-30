import * as Library from './preset-sync.js';
import { basicPhonePreset, entryProblem, hasPhoneSlots, phoneRule } from './preset-rules.js';
import { bindParameters } from './preset-parameters.js';
import { canToggle } from './groups.js';

const icon = name => '<i aria-hidden="true" class="fa-solid fa-' + name + '"></i>';
const roles = { system:'系统', user:'用户', assistant:'助手' };
const warn = text => toastr.warning(text, '', { escapeHtml: true });

// Tavern hides the browser arrow. Place our chevron over the native hit area
// so touch, mouse and keyboard all keep the platform select behaviour.
function decorateSelects(container) {
    for (const select of container.querySelectorAll('select')) {
        const wrap = document.createElement('span');
        wrap.className = 'pp-pe-select';
        select.replaceWith(wrap);
        wrap.append(select);
    }
}

export function renderPresetEditor({ host, store, bundle, create, openModal, escapeHtml: esc, group, hasPin,
    connection, projected, save, refresh, automatic, removed }) {
    const name = store.phonePresetName;
    const record = store.phonePresets[name];
    const p = record.settings;
    const names = Library.names(store);
    const current = Library.selectedOrder(record);
    const rows = current.order;
    const enabled = new Map(projected.map(e => [e.identifier, e.enabled]));
    const prompts = new Map(p.prompts.map(e => [e.identifier, e]));
    const candidates = p.prompts.filter(e => !e.system_prompt)
        .sort((a,b)=>String(a.name || '').localeCompare(b.name || ''));
    const selected = host.querySelector('#pp-pe-append')?.value;
    const rule = e => phoneRule(e,p);
    const active = () => store.phonePresetName === name && store.phonePresets[name] === record;
    function commit(redraw = true) {
        record.savedAt = Date.now();
        save();
        if (redraw) refresh();
    }
    function dialog(title, html, okLabel, onOk) {
        openModal({ title, chatTool:'preset-edit', bodyHtml:'<div class="pp-pe-form">' + html + '</div>', okLabel,
            onOk() {
                if (!active()) { warn('预设已切换，请重新打开'); return; }
                return onOk(document.querySelector('#pp-modal-body .pp-pe-form'));
            } });
    }
    const option = (value,label,selected) => '<option value="' + esc(value) + '"' + (selected ? ' selected' : '') + '>' + esc(label) + '</option>';
    function nameDialog(mode, imported, suggested) {
        const base = mode === 'rename' ? name : Library.uniqueName(store.phonePresets,
            suggested || (mode === 'copy' ? name + ' 副本' : '📱 小手机基础预设'));
        const title = { new:'新建预设', copy:'复制预设', rename:'重命名', import:'导入预设' }[mode];
        dialog(title, '<label>预设名称<input id="pp-new-preset-name" type="text" value="' + esc(base) + '"></label>' +
            '<p>' + (mode === 'new' ? '从基础提示词和私聊、群聊格式开始。' : '只更改小手机预设库。') + '</p>',
            mode === 'rename' ? '保存' : '保存并使用', form => {
                const next = form.querySelector('input').value.trim();
                if (next === name && mode === 'rename') return;
                if (!next || Library.uniqueName(store.phonePresets,next) !== next) {
                    warn('请输入未使用的名称'); return false;
                }
                if (mode === 'rename') {
                    store.phonePresets[next] = { ...record, name:next };
                    delete store.phonePresets[name];
                    store.phonePresetName = next;
                } else {
                    const source = imported || (mode === 'copy' ? p : basicPhonePreset(bundle));
                    Library.add(store,next,source,mode === 'copy' ? current.character_id : source.phoneOrderId);
                }
                commit();
                host.scrollTop = 0;
            });
        document.getElementById('pp-new-preset-name').select();
    }
    if (create) return nameDialog('new');

    function edit(entry) {
        const e = entry || { name:'', role:'system', content:'', identifier:'pp_custom_' + cryptoId(),
            system_prompt:false, marker:false, enabled:false, forbid_overrides:false, injection_trigger:[] };
        const locked = rule(e);
        const triggers = ['normal','continue','impersonate','swipe','regenerate','quiet'];
        const captions = ['普通','续写','代写','滑动','重新生成','Quiet'];
        let initial;
        const read = form => {
            const field = key => form.querySelector('[name="'+key+'"]');
            return {
                name:field('name').value, role:field('role').value,
                ...(!e.marker && {content:field('content').value}),
                injection_position:Number(field('position').value), injection_depth:Number(field('depth').value),
                injection_order:Number(field('priority').value), forbid_overrides:field('forbid').checked,
                injection_trigger:Array.from(form.querySelectorAll('[name=trigger]:checked'), el=>el.value),
            };
        };
        dialog(entry ? '编辑条目' : '新建条目', `
            <div class="pp-pe-fields"><label>名称${locked ? ' · ' + locked : ''}<input type="text" name="name" ${locked ? 'readonly' : ''} value="${esc(e.name || '')}"></label>
            <label>身份<select name="role">${Object.entries(roles).map(([v,t])=>option(v,t,v===e.role)).join('')}</select></label></div>
            <details><summary>触发条件 · ${e.injection_trigger?.length ? e.injection_trigger.map(v=>esc(captions[triggers.indexOf(v)] || v)).join('、') : '全部'}</summary>
            <div class="pp-pe-checks">${triggers.map((v,i)=>'<label><input type="checkbox" name="trigger" value="'+v+'" '+(e.injection_trigger?.includes(v)?'checked':'')+'>'+captions[i]+'</label>').join('')}</div>
            <p>不选即全部触发。关联主聊时使用 Quiet。</p></details>
            <div class="pp-pe-placement"><label>位置<select name="position">${option(0,'相对',!e.injection_position)}${option(1,'聊天内',e.injection_position===1)}</select></label>
            <label>深度<input type="number" name="depth" min="0" max="9999" required value="${Number(e.injection_depth ?? 4)}"></label>
            <label>顺序<input type="number" name="priority" min="0" max="9999" required value="${Number(e.injection_order ?? 100)}"></label></div>
            <label ${['main','jailbreak'].includes(e.identifier)?'':'hidden'}><input type="checkbox" name="forbid" ${e.forbid_overrides ? 'checked' : ''}>禁止角色卡覆盖</label>
            ${e.marker ? '<p>此条目由角色卡、世界书或主聊记录自动填充。</p>' :
                '<label>提示词<textarea name="content" rows="9">' + esc(e.content || '') + '</textarea></label>'}
            ${entry?'':'<p>保存后，点链条应用到当前排列，再打开开关。</p>'}`,
            '保存', form => {
                if (form.querySelector('input:not(:disabled):invalid')?.reportValidity() === false) return false;
                // Updating the text must not normalize unrelated legacy values.
                const next = { ...e };
                for (const [key,value] of Object.entries(read(form))) {
                    if (entry && JSON.stringify(initial[key]) === JSON.stringify(value)) continue;
                    if (key === 'injection_trigger') {
                        next[key] = [...(e.injection_trigger || []).filter(t=>!triggers.includes(t)), ...value];
                    } else next[key] = value;
                }
                const problem = entryProblem(entry,next,p);
                if (!next.name?.trim() || problem) { warn(problem || '请填写条目名称'); return false; }
                if (entry) Object.assign(entry,next);
                else p.prompts.push(next);
                commit();
                if (!entry) {
                    const picker = host.querySelector('#pp-pe-append');
                    picker.value = next.identifier;
                    picker.scrollIntoView({block:'nearest'});
                    picker.onchange();
                }
            });
        const modal = document.getElementById('pp-modal-body');
        decorateSelects(modal);
        const position = modal.querySelector('[name=position]');
        position.onchange = () => {
            for (const field of modal.querySelectorAll('[name=depth],[name=priority]')) {
                field.disabled = field.parentElement.hidden = position.value !== '1';
            }
        };
        position.onchange();
        for (const box of modal.querySelectorAll('[name=trigger]')) box.onchange = () => {
            const values = read(modal).injection_trigger;
            modal.querySelector('summary').textContent = '触发条件 · ' + (values.map(v=>captions[triggers.indexOf(v)]).join('、') || '全部');
        };
        initial = read(modal);
    }

    function renderRow(row,i) {
        const e = prompts.get(row.identifier);
        if (!e) return '';
        const badge = rule(e);
        const on = !!enabled.get(e.identifier);
        const label = esc(e.name || e.identifier);
        const role = e.role === 'user' ? 'user' : e.role === 'assistant' ? 'robot' : '';
        const injected = e.injection_position === 1;
        const [symbol,kind] = injected ? ['syringe','聊天内注入'] : e.marker ? ['thumb-tack','占位条目'] :
            !e.system_prompt ? ['asterisk','预设条目'] : e.forbid_overrides ? ['star','重要提示词'] : ['square-poll-horizontal','全局提示词'];
        const editable = !e.marker || ['charDescription','charPersonality','scenario','personaDescription','worldInfoBefore','worldInfoAfter'].includes(e.identifier);
        return `<div class="pp-pe-row" data-entry="${esc(e.identifier)}" data-index="${i}">
            <button type="button" data-move aria-label="移动条目">${icon('bars')}</button>
            <button type="button" data-inspect title="查看${label}" aria-label="查看${label}，${roles[e.role] || '系统'}">
                <span title="${kind}">${icon(symbol)}</span>
                <span>${label}${role ? ' <i class="fa-solid fa-'+role+'" data-role="'+esc(e.role)+'" title="'+roles[e.role]+'"></i>' : ''}
                ${injected ? '<small>@ '+Number(e.injection_depth ?? 4)+'</small>' : ''}
                ${badge ? '<small class="pp-entry-lock">'+icon('lock')+' '+badge+'</small>' : ''}</span>
            </button>
            ${badge || e.system_prompt ? '<span></span>' : '<button type="button" data-detach title="取消应用" aria-label="取消应用'+label+'">'+icon('chain-broken')+'</button>'}
            ${editable ? '<button type="button" data-edit title="编辑" aria-label="编辑'+label+'">'+icon('pencil')+'</button>' : '<span></span>'}
            <button type="button" data-toggle role="switch" aria-checked="${on}" aria-label="${label}开关">${icon(on?'toggle-on':'toggle-off')}</button>
        </div>`;
    }
    const scroll = host.scrollTop;
    const wasOpen = host.querySelector('.pp-pe-params')?.open;
    const action = (key,text,symbol) => '<button type="button" data-op="'+key+'">'+icon(symbol)+text+'</button>';
    host.innerHTML = `<section class="pp-pe-panel">
        <select id="pp-preset-choice" aria-label="当前小手机预设">${names.map(n=>option(n,n,n===name)).join('')}</select>
        <div class="pp-pe-tools">${action('copy','复制','clone')}${action('rename','改名','pen')}${action('import','导入','file-import')}${action('export','导出','file-export')}${action('delete','删除','trash-can')}</div>
        <input type="file" accept="application/json,.json" hidden>
        </section>
        <details class="pp-pe-panel pp-pe-params" ${wasOpen?'open':''}><summary>生成参数 <small></small></summary>
        <div class="pp-param-list"></div></details>
        <section class="pp-pe-panel">
        <div class="pp-pe-head"><strong>提示词条目</strong><select id="pp-preset-order" aria-label="使用的排列">${p.prompt_order.map((g,i)=>option(i,'排列 '+g.character_id,g===current)).join('')}</select></div>
        <div class="pp-pe-bar">
            <select id="pp-pe-append" aria-label="选择条目">${candidates.map(e=>option(e.identifier,e.name || e.identifier,selected===e.identifier)).join('')}</select>
            <button type="button" data-op="apply" title="应用条目" aria-label="应用条目">${icon('chain')}</button>
            <button type="button" data-op="remove" title="删除条目" aria-label="删除条目">${icon('x')}</button>
            <button type="button" data-op="add" title="新建条目" aria-label="新建条目">${icon('plus-square')}</button>
        </div>
        <div class="pp-pe-head"><small>${group?'群聊':'私聊'} · ${rows.length} 条 · 自动保存</small><small>取消应用　编辑　开关</small></div>
        <div class="pp-pe-rows">${rows.map(renderRow).join('')}</div>
        </section>`;
    bindParameters(host.querySelector('.pp-pe-params'),p,connection,esc,()=>commit(false));
    decorateSelects(host);
    const picker = host.querySelector('#pp-pe-append');
    picker.onchange = () => {
        const prompt = prompts.get(picker.value);
        host.querySelector('[data-op=apply]').disabled = !prompt || rows.some(r=>r.identifier===picker.value);
        host.querySelector('[data-op=remove]').disabled = !prompt || !!rule(prompt) || prompt.system_prompt;
    };
    picker.onchange();
    host.scrollTop = scroll;
    const file = host.querySelector('[type=file]');
    file.onchange = async () => {
        const input = file.files[0];
        if (!input) return;
        try {
            const value = JSON.parse(await input.text());
            if (!Library.validPreset(value) || !hasPhoneSlots(value)) throw Error();
            if (active()) nameDialog('import',value,input.name.replace(/\.json$/i,''));
        } catch { warn('请选择包含短信变量和排列的小手机预设 JSON'); }
        file.value = '';
    };
    host.onchange = event => {
        const el = event.target;
        if (!active()) return;
        if (el.id === 'pp-preset-choice') store.phonePresetName = el.value;
        else if (el.id === 'pp-preset-order') record.orderId = p.prompt_order[el.value].character_id;
        else return;
        commit();
    };
    function move(from,to) {
        if (!active() || from === to || to < 0 || to >= rows.length) return;
        rows.splice(to,0,rows.splice(from,1)[0]);
        commit();
    }
    host.onclick = event => {
        const b = event.target.closest('button');
        if (!b || !active()) return;
        const op = b.dataset.op;
        if (op === 'copy' || op === 'rename') return nameDialog(op);
        if (op === 'import') return file.click();
        if (op === 'export') {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob([JSON.stringify({...Library.portable(p),phoneOrderId:current.character_id}, null, 2)], {type:'application/json'}));
            link.download = name + '.json';
            link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),1000);
            return;
        }
        if (op === 'delete') {
            if (names.length === 1) return warn('请至少保留一份小手机预设');
            if (!window.confirm('从小手机删除「'+name+'」？酒馆原件不受影响。')) return;
            delete store.phonePresets[name];
            store.phonePresetName = names.find(n=>n!==name);
            return commit();
        }
        if (op === 'add') return edit();
        if (op === 'apply' || op === 'remove') {
            const e = prompts.get(picker.value);
            if (!e || e.system_prompt) return;
            if (op === 'apply') {
                if (rows.some(r=>r.identifier===e.identifier)) return;
                rows.unshift({identifier:e.identifier,enabled:false});
            } else {
                if (rule(e) || !window.confirm('从所有排列删除「'+e.name+'」？如需保留正文，请改用断链取消应用。')) return;
                p.prompts = p.prompts.filter(item=>item!==e);
                for (const g of p.prompt_order) g.order = g.order.filter(r=>r.identifier!==e.identifier);
                removed(p, e.identifier);
            }
            return commit();
        }
        const i = Number(b.closest('[data-index]').dataset.index);
        const row = rows[i], id = row.identifier, e = prompts.get(id);
        if (id === 'pp_phone_social' && (b.hasAttribute('data-edit') || b.hasAttribute('data-inspect'))) return automatic(id);
        if (b.hasAttribute('data-inspect')) {
            openModal({title:e.name || id,chatTool:'preset-edit',okLabel:'关闭',
                bodyHtml:'<div class="pp-pe-preview">'+esc(e.marker ? '由角色卡、世界书或主聊记录填充。' : e.content || '暂无提示词')+'</div>'});
            return;
        }
        if (b.hasAttribute('data-detach')) {
            if (rule(e) || e.system_prompt) return;
            picker.value = id;
            rows.splice(i,1);
            commit();
            return;
        }
        if (b.hasAttribute('data-edit')) return edit(e);
        if (b.hasAttribute('data-move')) {
            return dialog('移动条目','<label>移到第几条<input type="number" min="1" max="'+rows.length+'" value="'+(i+1)+'"></label>','移动',form=>{
                const value = form.querySelector('input');
                if (!value.reportValidity() || !value.value) return false;
                move(i,Number(value.value)-1);
            });
        }
        const kind = rule(e);
        if (kind === '自动') return automatic(id);
        if (!canToggle(id,group)) return warn(group ? '请检查私聊模式或群聊语言中的翻译开关' : '请进入群聊调整此开关');
        if (kind?.endsWith('必需') && enabled.get(id)) return warn(kind+'条目不能关闭');
        if (id === 'pp_phone_pinned_memory' && !hasPin) return warn('请先在记忆管理中填写置顶记忆');
        if (id.startsWith('pp_group_')) row.groupEnabled = !enabled.get(id);
        else row.enabled = !row.enabled;
        commit();
    };
    const list = host.querySelector('.pp-pe-rows');
    // Pointer capture keeps touch sorting inside the phone. A tap opens
    // numeric positioning for long lists and keyboard users.
    list.onpointerdown = event => {
        const handle = event.target.closest('[data-move]');
        if (!handle || event.button !== 0) return;
        const row = handle.parentElement;
        const start = event.clientY;
        const from = Number(row.dataset.index);
        let moving = false;
        list.setPointerCapture(event.pointerId);
        list.onpointermove = e => {
            if (!moving && Math.abs(e.clientY-start)<6) return;
            moving = true;
            row.classList.add('moving');
            const bounds = host.getBoundingClientRect();
            if (e.clientY < bounds.top+40) host.scrollTop -= 16;
            if (e.clientY > bounds.bottom-40) host.scrollTop += 16;
            const target = [...list.children].find(child=>{
                const box = child.getBoundingClientRect();
                return child!==row && e.clientY < box.top + box.height/2;
            });
            if (target !== row.nextElementSibling) list.insertBefore(row,target || null);
        };
        list.onpointerup = list.onpointercancel = e => {
            list.onpointermove = list.onpointerup = list.onpointercancel = null;
            if (!moving) { if (e.type === 'pointerup') handle.click(); return; }
            const to = [...list.children].indexOf(row);
            if (e.type==='pointercancel' || from===to) refresh();
            else move(from,to);
        };
    };
}

function cryptoId() {
    return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
}
