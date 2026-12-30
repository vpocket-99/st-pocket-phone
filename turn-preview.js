import { messageLabel } from './memory-context.js';

// A transcript is a window's in-memory identity. No connection objects,
// transport headers, images or private provider reasoning are kept here.
const recent = new WeakMap();
export const latest = thread => recent.get(thread);

function clean(text) {
    return String(text || '')
        .replace(/data:(?:image|audio)\/[^;,\s]+;base64,[A-Za-z0-9+/=]+/gi, '[已省略附件]')
        .replace(/\bBearer\s+[^\s"']+|\bsk-[a-zA-Z0-9_-]{12,}/gi, '[已隐藏凭据]');
}

function contentOf(content) {
    if (typeof content === 'string') return clean(content);
    if (!Array.isArray(content)) return '[非文本内容]';
    return content.map(p => typeof p === 'string' ? clean(p) : p?.type === 'text' ? clean(p.text) : '[已省略附件]').join('\n');
}

function checkRows(data, messages) {
    const ids = messages.map(m => m.identifier);
    const order = data.audit.order || [];
    const rows = [];
    function rule(title, keys, required = false, hint = '', expected = '') {
        const found = messages.filter(m=>keys.includes(m.identifier));
        const present = found.length && (!expected || found.some(m=>m.content.includes(clean(expected))));
        const matched = order.filter(r=>keys.includes(r.identifier));
        const empty = keys.includes('charPersonality') && data.audit.hasPersonality === false;
        const reason = found.length ? '缺少变量内容' : !matched.length ? '未配置' : !matched.some(r=>r.enabled) ? '预设已关闭' : empty ? '角色卡未填写' : '未注入';
        rows.push({title, ok:!!present, warn:!present && required, value:present ? hint || '已注入' : reason});
    }
    function count(title,id,unit) {
        const n = ids.filter(k=>k===id).length;
        rows.push({title,ok:!!n,value:n ? n+' '+unit : '无记录'});
    }
    rule('角色描述',['charDescription']);
    rule('角色性格',['charPersonality']);
    rule('用户人设',['sms_user_persona','personaDescription']);
    const hits = data.lore?.allActivatedEntries?.size ?? data.audit.lore;
    const scan = data.audit.loreStatus || (hits == null ? '未扫描' : hits ? '命中 '+hits+' 条' : '未命中');
    rows.push({title:'世界书扫描', ok:hits>0, value:scan});
    if (data.branch) rule('支线背景',['branchScene']);
    else count('主聊历史','mainHistory','楼');
    count('历史短信','smsTail','条');
    if (data.group) {
        rule('群聊场景',['pp_group_scene'],true);
        if (data.memberMemories?.length) {
            const included = ids.includes('memberPrivateMemory') && data.memberUsed;
            rows.push({title:'成员个人记忆',ok:!!included,value:included ? included+' 段，已标注各自知情人' : '未带入'});
        }
        rule('群成员与语言',['pp_group_members'],true,data.group.members.length+' 人',data.phoneGroupMembers);
        rule('多人互动',['pp_group_interaction'],true);
        rule('署名与气泡',['pp_group_format'],true);
        rule('群聊翻译',['pp_group_translation'],data.group.translate !== false && !order.some(r=>r.identifier==='pp_group_translation' && r.groupEnabled===false));
    } else {
        rule('气泡规则',['sms_format']);
        rule('多语言翻译',['pp_phone_multilang','sms_translation'],!!data.Language);
    }
    rule('短信解读',[data.group ? 'pp_group_thinking':'sms_thinking_rules']);
    rule('心理话',[data.group ? 'pp_group_heart':'pp_phone_heart']);
    return rows;
}

export function start(thread, data, assembled, name) {
    const snap = { time:Date.now(), name:clean(name), group:!!data.group, branch:!!data.branch, legacy:!!data.legacyGroup,
        language:clean(data.Language), members:clean(data.phoneGroupMembers), raw:'', messages:[], checks:[], state:'准备中' };
    const tails = new Set(data.smsTail);
    const labels = assembled.map(m => {
        if (data.audit.stamped?.current === m) m = data.audit.stamped.row;
        return messageLabel(m) || (tails.has(m) ? {identifier:'smsTail',name:'历史短信'} : {});
    });
    const refresh = () => snap.refresh?.();
    recent.set(thread,snap);
    return {
        sent(messages) {
            if (!Array.isArray(messages)) return;
            snap.time = Date.now();
            snap.state = '接收中';
            snap.raw = '';
            snap.messages = messages.map((m,i) => {
                const label = messageLabel(m) || (messages.length===labels.length ? labels[i] : null);
                return {role:clean(m.role), content:contentOf(m.content), name:clean(label?.name), identifier:label?.identifier};
            });
            snap.checks = checkRows(data,snap.messages);
            refresh();
        },
        append(chunk) { snap.raw += chunk; },
        finish(state) {
            snap.raw = clean(snap.raw);
            snap.state = state;
            refresh();
        },
    };
}

export function promptText(snap) {
    return snap.messages.map(m => '[' + m.role.toUpperCase() + ']\n' + m.content).join('\n\n');
}

const labels = { charDescription:'角色描述', charPersonality:'角色性格', scenario:'场景', worldInfoBefore:'前置世界书', worldInfoAfter:'后置世界书',
    personaDescription:'用户人设', dialogueExamples:'对话示例', sms_user_input:'本轮短信' };

export function open(thread, openModal, esc) {
    const snap = latest(thread);
    let box;
    openModal({
        title:'本轮提示词预览', chatTool:'turn', okLabel:'完成',
        bodyHtml: snap ? `<div class="pp-trace-tabs">
            <button type="button" data-trace="check">注入检查</button>
            <button type="button" data-trace="prompt">完整提示词</button>
            <button type="button" data-trace="raw">AI 原始回复</button></div>
            <div class="pp-trace-content"></div>`
            : '<div class="pp-trace-empty"><i class="fa-solid fa-file-lines"></i><strong>还没有本轮请求</strong><p>在这个窗口发送短信或让角色开场后，就能查看提示词和原始回复。刷新酒馆后记录会清空。</p></div>',
        onClose() {
            if (snap) delete snap.refresh;
            box?.replaceChildren();
        },
    });
    box = document.getElementById('pp-modal-body');
    if (!snap || !box) return;
    let active = 'check';
    const panel = box.querySelector('.pp-trace-content'), tabs = box.querySelectorAll('[data-trace]');
    function render() {
        const time = new Date(snap.time).toLocaleTimeString('zh-CN',{hour12:false});
        const head = `<div class="pp-trace-head"><strong>${esc(snap.name)}</strong><time>${time}</time>
            <span>${snap.branch?'独立支线':'连接主对话'} · ${snap.group?'群聊':'私聊'}</span><span>${esc(snap.state)}</span></div>`;
        for (const b of tabs) b.setAttribute('aria-pressed',String(b.dataset.trace===active));
        const copy = text => `<button type="button" data-copy-turn><i class="fa-solid fa-copy"></i> ${text}</button>`;
        const note = text => '<p class="pp-trace-note">'+esc(text)+'</p>';
        let html = head;
        if (active==='check') {
            if (snap.legacy) html += note('旧预设缺少群聊规则，本轮已临时补齐。');
            if (!snap.messages.length) html += note('尚未发送请求。');
            else {
                if (snap.group && !snap.members) html += note('发送时名单为空，成员会按群默认语言发言。');
                const missing = snap.checks.filter(row=>row.warn).map(row=>row.title);
                if (missing.length) html += note('请检查预设中的「'+missing.join('」「')+'」。');
                html += '<div class="pp-trace-list">'+snap.checks.map(r=>`<div class="pp-trace-row" data-state="${r.ok?'ok':r.warn?'warn':'off'}">
                    <i class="fa-solid fa-${r.ok?'circle-check':r.warn?'triangle-exclamation':'minus'}"></i><span>${r.title}</span><small>${r.value}</small></div>`).join('')+'</div>';
                if (snap.group || snap.language) html += '<h4>'+(snap.group?'成员语言':'回复语言')+'</h4><div class="pp-trace-list pp-trace-lang">'+
                    (snap.group?'群默认 · ':'')+esc(snap.language || '跟随人设')+(snap.members?'\n'+esc(snap.members):'')+'</div>';
                html += '<p class="pp-trace-foot">仅保留此窗口最近一次短信请求，刷新后清空。</p>';
            }
        } else if (active==='prompt') {
            if (snap.messages.length) {
                html += '<div class="pp-trace-actions"><button type="button" data-fold>全部展开</button>'+copy('复制完整提示词')+'</div>';
                html += '<div class="pp-trace-list">'+snap.messages.map((m,i)=>`<details><summary>
                    <small>${esc(m.role.toUpperCase())}</small><span>${esc(labels[m.identifier] || m.name || '消息 '+(i+1))}</span><i class="fa-solid fa-chevron-down"></i></summary>
                    <pre>${esc(m.content)}</pre></details>`).join('')+'</div>';
            } else html += note('尚未发送请求。');
        } else {
            html += snap.raw ? '<div class="pp-trace-actions"><span>解析前的正文</span>'+copy('复制原文')+'</div><pre class="pp-trace-list">'+esc(clean(snap.raw))+'</pre>'
                : note(snap.state==='接收中'?'正在等待模型回复…':'没有收到正文。');
        }
        panel.innerHTML = html;
        const fold = panel.querySelector('[data-fold]');
        if (fold) fold.onclick = () => {
            const items = [...panel.querySelectorAll('details')], expand = items.some(d=>!d.open);
            for (const d of items) d.open = expand;
            fold.textContent = expand ? '全部收起':'全部展开';
        };
        const copyButton = panel.querySelector('[data-copy-turn]');
        if (copyButton) copyButton.onclick = async () => {
            const text = active==='raw' ? clean(snap.raw) : promptText(snap);
            try {
                await navigator.clipboard.writeText(text);
                copyButton.textContent = '已复制';
            } catch {
                const area = document.createElement('textarea');
                area.readOnly = true;
                area.value = text;
                copyButton.after(area);
                area.select();
                if (document.execCommand?.('copy')) { area.remove(); copyButton.textContent = '已复制'; }
                else copyButton.textContent = '请长按复制';
            }
        };
    }
    for (const b of tabs) b.onclick = () => { active=b.dataset.trace; render(); panel.scrollTop=0; };
    snap.refresh = render;
    render();
}
