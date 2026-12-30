import { cleanName, member, add } from './groups.js';

export function parseCandidates(text) {
    const source = String(text).replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi,'');
    const start = source.indexOf('['), end = source.lastIndexOf(']');
    if (start < 0 || end < start) return [];
    try {
        return JSON.parse(source.slice(start, end + 1)).slice(0, 40).flatMap(value => {
            const name = cleanName(typeof value === 'string' ? value : value?.name);
            const aliases = Array.isArray(value?.aliases) ? value.aliases.map(cleanName).filter(Boolean).slice(0,6) : [];
            const language = typeof value?.language === 'string' ? value.language.trim().slice(0,40) : '';
            return name ? [{name, aliases, language}] : [];
        });
    } catch { return []; }
}

// All edits are local to the dialog until confirmation. Only public identity
// fields are selectable. Photos and voices never enter a model request.
export function mountMemberPicker(host, { saved, user, existing = [], linked, loadBooks, preview, identify, onSelection, escapeHtml: esc, languageField, options }) {
    const excluded = {members:existing};
    const reserved = n => !n || n.toLowerCase() === user.trim().toLowerCase() || member(excluded, n);
    const choices = saved.filter(m => !reserved(m.name));
    host.innerHTML = `<div class="pp-pick-head"><strong>选择成员 <span data-count></span></strong></div>
        <div class="pp-pick-options"></div><div class="pp-pick-list"></div>
        <button type="button" data-manual><i class="fa-solid fa-plus"></i> 手动添加</button>
        <details class="pp-scan">
            <summary><b>AI 识别</b><small>可选 · 消耗 Token</small><i class="fa-solid fa-chevron-down"></i></summary>
            <p>点击下方按钮会额外请求一次聊天模型，按接口计费。识别后可修改名单。</p>
            <p data-scan-model></p>
            <div class="pp-scan-sources">
                <label><input type="checkbox" data-persona checked>人设<small>${linked ? '卡名、描述、性格和场景' : '卡名、描述和性格'}</small></label>
                <label><input type="checkbox" data-world checked>世界书<small>当前角色卡绑定的主书和附加书</small></label>
                <div data-books></div>
                ${linked ? '<label><input type="checkbox" data-recent checked>主聊剧情<small>最近 12 条，每条取末尾 1200 字</small></label>' : ''}
            </div>
            <p data-scan-input></p>
            <details><summary>查看实际提示词和输入内容</summary>
                <strong>系统提示词</strong><pre data-scan-prompt></pre>
                <strong>发送的资料</strong><pre data-scan-data></pre>
            </details>
            <button type="button" data-identify disabled>开始 AI 识别</button>
        </details>
        <p data-result role="status"></p>`;
    const list = host.querySelector('.pp-pick-list'), tray = host.querySelector('.pp-pick-options');
    const status = host.querySelector('[data-result]'), scan = host.querySelector('[data-identify]');
    const rows = () => [...list.querySelectorAll('details')];
    const value = (row, key) => row.querySelector('[data-' + key + ']').value.trim();
    const selection = () => rows().map(row => {
        const name = value(row,'name');
        return {name, profileId:row.dataset.personName === name ? row.dataset.personId : undefined};
    }).filter(m => m.name);
    const find = name => rows().find(row => value(row,'name') === name);
    const spoken = id => options.find(o => o.id === id)?.label || id || '跟随群聊';
    function refresh() {
        host.querySelector('[data-count]').textContent = selection().length + ' 人';
        choices.forEach((m,i) => tray.children[i].setAttribute('aria-pressed',String(!!find(m.name))));
        for (const row of rows()) {
            const name = value(row,'name'), field = row.querySelector('select');
            const local = field.value === 'custom' ? row.querySelector('.pp-group-lang input').value.trim() : field.value;
            row.querySelector('summary b').textContent = name || '新成员';
            row.querySelector('summary small').textContent = spoken(local || choices.find(m=>m.name===name)?.language);
        }
        onSelection?.();
    }
    function append(m = {}) {
        const row = document.createElement('details');
        if(m.profileId) { row.dataset.personId=m.profileId; row.dataset.personName=m.name; }
        const lang = options.find(o=>o.label===m.language || o.native===m.language)?.id || m.language || '';
        row.innerHTML = `<summary><b></b><small></small><i class="fa-solid fa-chevron-down"></i></summary>
            <label>姓名<input type="text" data-name maxlength="48" value="${esc(m.name || '')}"></label>
            <label>本群别名<input type="text" data-alias placeholder="用顿号分隔" value="${esc((m.aliases || []).join('、'))}"></label>
            ${languageField('本群语言',lang,'使用成员默认或群聊语言')}
            <button type="button" data-remove>移出名单</button>`;
        list.append(row);
        row.querySelector('[data-remove]').onclick = () => { row.remove(); refresh(); };
        if (!m.name) {
            row.open = true;
            row.querySelector('input').focus();
        }
        return row;
    }
    for (const m of choices) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.textContent = m.name;
        chip.onclick = () => {
            const row = find(m.name);
            if (row) row.remove();
            else append({name:m.name,profileId:m.profileId});
            refresh();
        };
        tray.append(chip);
    }
    list.oninput = list.onchange = refresh;
    host.querySelector('[data-manual]').onclick = () => { append(); refresh(); };
    let controller, shown, books, loading;
    const panel = host.querySelector('.pp-scan');
    const sources = panel.querySelector('.pp-scan-sources');
    const world = sources.querySelector('[data-world]');
    const bookList = sources.querySelector('[data-books]');
    const model = panel.querySelector('[data-scan-model]');
    const info = panel.querySelector('[data-scan-input]');
    const prompt = panel.querySelector('[data-scan-prompt]');
    const data = panel.querySelector('[data-scan-data]');
    function renderBooks(items) {
        bookList.replaceChildren();
        const note = document.createElement('p');
        note.textContent = items.length ? '含未触发关键词的启用条目。可展开勾选，识别只发送关键词和正文。' : '这张卡没有绑定世界书。';
        bookList.append(note);
        for (const {name, entries} of items) {
            const box = document.createElement('details');
            box.innerHTML = '<summary><b>'+esc(name)+'</b><small></small></summary>'+
                '<button type="button" data-toggle></button><div class="pp-book-entries"></div>';
            const rows = box.querySelector('.pp-book-entries');
            for (const entry of entries) {
                const label = document.createElement('label');
                label.innerHTML = '<input type="checkbox" checked><span>'+esc(entry.label)+'</span>';
                entry.input = label.firstChild;
                rows.append(label);
            }
            const toggle = box.querySelector('button');
            const count = () => {
                const n = entries.filter(e=>e.input.checked).length;
                box.querySelector('small').textContent = '已选 '+n+' / '+entries.length;
                toggle.hidden = !entries.length;
                toggle.textContent = n ? '全部取消' : '全选';
            };
            toggle.onclick = () => {
                const check = !entries.some(e=>e.input.checked);
                for (const e of entries) e.input.checked = check;
                count();
                showPlan();
            };
            box.onchange = count;
            count();
            bookList.append(box);
        }
    }
    function showPlan() {
        bookList.hidden = !world.checked;
        try {
            const selected = world.checked && books ? books.flatMap(b=>b.entries.filter(e=>e.input.checked).map(e=>e.data)) : [];
            const plan = preview({persona:sources.querySelector('[data-persona]').checked,
                recent:!!sources.querySelector('[data-recent]')?.checked, world:selected});
            model.textContent = (plan.custom ? '自定义连接 · ' : '酒馆连接 · ') + (plan.model || '未选择聊天模型');
            prompt.textContent = plan.messages[0].content;
            data.textContent = plan.messages[1].content;
            const size = data.textContent.length + prompt.textContent.length;
            info.textContent = '另含用户名、聊天名称与补充设定。不含小手机短信、记忆或开场情景。'+
                '本次共 '+selected.length+' 条世界书、'+plan.historyCount+' 条主聊，输入约 '+size.toLocaleString()+' 字符。'+
                (size>24000 ? '资料较长，建议精简世界书条目以节省 Token。' : '');
            scan.disabled = !plan.model || !!controller || (world.checked && !books);
            if (world.checked && !books) {
                if (!loading) {
                    bookList.textContent = '正在读取绑定的世界书…';
                    loading = loadBooks().then(items=>{
                        renderBooks(items);
                        books = items;
                        if (panel.open) showPlan();
                    }).catch(()=>{
                        bookList.textContent = '读取失败。请重新勾选以重试，或取消世界书后再识别。';
                    }).finally(()=>{ loading = null; });
                }
                shown = undefined;
                return;
            }
            return shown = plan;
        } catch {
            scan.disabled = true;
            shown = undefined;
            model.textContent = info.textContent = prompt.textContent = data.textContent = '';
            status.textContent = '当前资料已变化，请重新打开成员选择。';
        }
    }
    sources.onchange = showPlan;
    panel.ontoggle = () => { if (panel.open) showPlan(); };
    const cancel = () => {
        if (controller && status.textContent === '正在识别成员…') status.textContent = '已取消识别。';
        controller?.abort();
        controller = null;
        sources.inert = false;
        scan.disabled = !shown?.model;
    };
    scan.onclick = async () => {
        const previous = shown;
        const plan = showPlan();
        if (!plan?.model || controller) return;
        if (JSON.stringify(plan)!==JSON.stringify(previous)) {
            status.textContent = '识别资料或模型已更新，请核对后再点一次。尚未发送。';
            return;
        }
        cancel();
        controller = new AbortController();
        const signal = controller.signal;
        scan.disabled = true;
        sources.inert = true;
        status.textContent = '正在识别成员…';
        try {
            const candidates = parseCandidates(await identify(signal,plan));
            if (signal.aborted) return;
            let added = 0, filled = 0;
            for (const m of candidates) {
                if (reserved(m.name)) continue;
                if (choices.some(p=>p.name===m.name && p.language)) m.language = '';
                const otherNames = new Set(rows().flatMap(r => value(r,'alias').split(/[,，、\n]/).map(s=>s.trim())));
                if (otherNames.has(m.name)) continue;
                m.aliases = m.aliases.filter(a => a!==m.name && !reserved(a) && !find(a) && !otherNames.has(a));
                const row = find(m.name);
                if (row) {
                    // Preserve explicit overrides and keep suggestions local until confirmation.
                    const select = row.querySelector('select');
                    if (!value(row,'alias') && m.aliases.length) {
                        row.querySelector('[data-alias]').value = m.aliases.join('、');
                        filled++;
                    }
                    if (!select.value && m.language) {
                        const lang = options.find(o=>[o.id,o.label,o.native].includes(m.language))?.id || m.language;
                        select.value = [...select.options].some(o=>o.value===lang) ? lang : 'custom';
                        if (select.value==='custom') row.querySelector('.pp-group-lang input').value = m.language;
                        filled++;
                    }
                    continue;
                }
                append(m);
                added++;
            }
            refresh();
            status.textContent = added || filled ? '新增 ' + added + ' 人，补充 ' + filled + ' 项。点名字检查别名和语言。' : '未发现新成员，可以手动添加。';
        } catch {
            if (!signal.aborted) status.textContent = '识别失败，请检查聊天模型连接或手动添加。';
        } finally {
            if (!signal.aborted) cancel();
        }
    };
    refresh();
    return { cancel, selection, update() { if (panel.open && !controller) showPlan(); }, read() {
        if (controller) throw Error('请等识别结束后再保存');
        const group = {members:[]};
        for (const row of rows()) {
            const name = cleanName(value(row,'name'));
            const aliases = [...new Set(value(row,'alias').split(/[,，、\n]/).filter(s=>s.trim()).map(cleanName))];
            if ([name,...aliases].some(n => reserved(n) || member(group,n)) || aliases.includes(name)) {
                row.open = true;
                row.querySelector('input').focus();
                throw Error('请检查姓名与别名，不能留空、重复或与用户同名');
            }
            const m = add(group, name, true);
            if(row.dataset.personId && row.dataset.personName===name) m.profileId=row.dataset.personId;
            m.aliases = aliases;
            const lang = row.querySelector('select').value;
            m.language = lang === 'custom' ? row.querySelector('.pp-group-lang input').value.trim() : lang;
        }
        return group.members;
    }};
}
