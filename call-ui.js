import { callLine, outcomes, duration, preferences, speechParts } from './calls.js';
import { splitTranslation } from './conversation.js';

const icon = name => '<i aria-hidden="true" class="fa-solid fa-' + name + '"></i>';
const escape = s => String(s ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const button = (action, glyph, label) => '<button type="button" data-call="'+action+'" title="'+label+'" aria-label="'+label+'">'+icon(glyph)+'</button>';

const stamp = ts => new Date(ts).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
const outcome = m => outcomes[m.status] || '通话结束';
const connected = m => m.elapsed > 0 || ['ended','hung'].includes(m.status);

export function card(m, idx) {
    const live = connected(m);
    const direction = m.incoming ? '来电' : '去电';
    const status = live ? direction : outcome(m);
    return `<div class="pp-call-row ${m.incoming?'in':'out'}">
        <button type="button" data-call-record="${idx}" class="${live?'':'dropped'}" aria-label="${status}，查看通话记录">
            <span class="pp-log-icon">${icon('phone')}</span>
            <span><b>${live?'通话 '+duration(m.elapsed):status}</b><small>${icon(m.incoming?'arrow-down':'arrow-up')}${direction}　${stamp(m.ts)}</small></span>
            ${icon('chevron-right')}
        </button></div>`;
}
function speechHtml(text) {
    // Preserve the pairing in streamed captions, old transcripts and imports.
    const paragraphs = speechParts(text);
    return paragraphs.map(part => {
        const {original, translation} = splitTranslation(part);
        return escape(original) + (translation ? '<div class="pp-call-translation" lang="zh-CN">'+escape(translation)+'</div>' : '');
    }).join('\n');
}
function caption(row) {
    const m = callLine(row);
    const parts = m.role === 'char' ? speechParts(m.text) : [];
    if (parts.length < 2) return singleCaption(m);
    return parts.map((text,i) => singleCaption(i ? {role:'char',text} : {...m,text})).join('');
}
function singleCaption(m) {
    const own = m.role === 'user';
    const extra = [['思考',m.thinking,'brain'],['心理话',m.heart,'heart']].filter(([,v])=>v)
        .map(([title,v,glyph])=>'<details><summary>'+icon(glyph)+title+'</summary>'+escape(v)+'</details>').join('');
    return '<div class="pp-cue '+(own?'own':'peer')+'">'
        + (extra ? '<div class="pp-call-notes">'+extra+'</div>' : '')
        + (m.sound ? '<em>'+escape(m.sound)+'</em>' : '') + (own ? escape(m.text) : speechHtml(m.text))
        + '</div>';
}

export function details(rows, m, contact = {}) {
    const { name = '对方', avatar } = contact;
    const list = rows.filter(row=>row.callId === m.callId);
    const first = list[0];
    const when = new Date(first.ts).toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'short'});
    const direction = m.incoming ? '来电' : '去电';
    const at = first.connected || first.ts;
    const transcript = list.filter(row=>!row.status && !row.callStart);
    const turn = row => {
        const own = row.role==='user';
        return `<article class="${own?'mine':'theirs'}">
            <div class="pp-speaker"><b>${own?'我':escape(name)}</b><time>${duration(row.ts-at)}</time></div>
            ${caption(row)}</article>`;
    };
    const intro = first.callStart && (first.heart || first.thinking) ? caption({...first,text:''}) : '';
    return `<div class="pp-log-bar">
            <button type="button" data-log="back" aria-label="返回短信">${icon('chevron-left')}</button>
            <strong>通话记录</strong>
            <button type="button" data-log="redial" aria-label="回拨">${icon('phone')} 回拨</button>
        </div>
        <div class="pp-log-scroll" tabindex="0">
            <div class="pp-log-heading">
                <span class="pp-log-face">${avatar?'<img alt="" src="'+escape(avatar)+'">':icon('user')}</span>
                <div><strong>${escape(name)}</strong>
                <div>${direction} · ${connected(m)?duration(m.elapsed):outcome(m)}</div>
                <time>${escape(when)}　${stamp(first.ts)}</time></div>
            </div>
            <div class="pp-log-text">
                ${intro}
                ${transcript.map(turn).join('')}
                <p class="pp-log-end">${icon('phone-slash')}　${outcome(m)}　${stamp(m.ts)}</p>
                <button type="button" data-log="delete">删除通话记录</button>
                <div class="pp-log-confirm" hidden>删除这通电话和全部通话内容？<br>
                    <button type="button" data-log="cancel">取消</button>
                    <button type="button" data-log="confirm">确认删除</button>
                </div>
            </div>
        </div>
        <button type="button" data-log="jump" hidden></button>`;
}

export function openRecord(page, rows, m, contact, {back, redial, remove}) {
    page.innerHTML = details(rows,m,contact);
    const find = q => page.querySelector(q);
    const scroller = find('.pp-log-scroll');
    const jump = find('[data-log="jump"]');
    const confirm = find('.pp-log-confirm');
    const image = find('.pp-log-face img');
    if (image) image.onerror = () => { image.parentNode.innerHTML = icon('user'); };
    function updateJump() {
        const up = scroller.scrollTop > (scroller.scrollHeight-scroller.clientHeight)/2;
        jump.hidden = scroller.scrollHeight <= scroller.clientHeight+50;
        if (jump.dataset.up === String(up)) return;
        jump.dataset.up = String(up);
        jump.innerHTML = icon(up?'arrow-up':'arrow-down');
        jump.setAttribute('aria-label',up?'回到开头':'跳到最后一句');
    }
    scroller.onscroll = updateJump;
    const observer = new ResizeObserver(updateJump);
    observer.observe(scroller);
    observer.observe(find('.pp-log-text'));
    page.onkeydown = e => {
        if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); back(); }
    };
    page.onclick = e => {
        const action = e.target.closest('[data-log]')?.dataset.log;
        if (action==='back') back();
        if (action==='redial') redial();
        if (action==='confirm') remove();
        if (action==='jump') scroller.scrollTop = jump.dataset.up==='true' ? 0 : scroller.scrollHeight;
        if (action==='delete' || action==='cancel') {
            confirm.hidden = action==='cancel';
            find('[data-log="delete"]').hidden = !confirm.hidden;
            updateJump();
            scroller.scrollTop = scroller.scrollHeight;
        }
    };
    scroller.scrollTop = 0;
    scroller.focus({preventScroll:true});
    updateJump();
    return () => {
        observer.disconnect();
        page.onclick = page.onkeydown = null;
        page.replaceChildren();
    };
}
// Prepare one local audio context from a phone gesture, before an asynchronous
// reply can ring. Nothing is downloaded and the microphone is never requested.
let audio;
function context() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!audio || audio.state === 'closed') audio = new Audio();
    return audio;
}
export function prepareRing() {
    if (audio && audio.state !== 'closed') return;
    try {
        const ctx = context();
        if (!ctx) return;
        const silent = ctx.createBufferSource();
        silent.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        silent.connect(ctx.destination);
        silent.start();
        // Release the audio device while waiting for an actual incoming call.
        ctx.suspend().catch(()=>{});
    } catch { /* Autoplay or audio may be unavailable. */ }
}

function incomingAlerts(ring, vibrate) {
    let output, stopped = false;
    const buzz = pattern => {
        if (!vibrate) return;
        try { navigator.vibrate?.(pattern); } catch { /* Unsupported device. */ }
    };
    function silence() {
        buzz(0);
        output?.disconnect();
        output = null;
    }
    function pulse() {
        if (document.hidden || stopped) return;
        buzz([160,90,210]);
        if (!ring) return;
        try {
            const ctx = context();
            if (!ctx) return;
            output?.disconnect();
            const bus = output = ctx.createGain();
            bus.connect(ctx.destination);
            ctx.resume().then(()=>{
                if (stopped || document.hidden || bus !== output) return;
                for (const [delay,hz] of [[0,659],[.16,831],[.32,988],[.72,831],[.88,988]]) {
                    const tone = ctx.createOscillator(), gain = ctx.createGain(), at = ctx.currentTime + delay;
                    tone.frequency.value = hz;
                    gain.gain.setValueAtTime(0,at);
                    gain.gain.linearRampToValueAtTime(.075,at+.018);
                    gain.gain.exponentialRampToValueAtTime(.0001,at+.48);
                    tone.connect(gain).connect(bus);
                    tone.start(at);
                    tone.stop(at+.5);
                }
            }).catch(()=>{});
        } catch { /* Keep visual and vibration cues available. */ }
    }
    const visibility = () => document.hidden ? silence() : pulse();
    document.addEventListener('visibilitychange',visibility);
    const loop = setInterval(pulse,3100);
    pulse();
    return () => {
        stopped = true;
        clearInterval(loop);
        document.removeEventListener('visibilitychange',visibility);
        silence();
        if (ring && audio?.state === 'running') audio.suspend().catch(()=>{});
    };
}

export function mount(root, { name, avatar, poster, ring, vibrate, compact, exit }) {
    const screen = root.querySelector('.pocket-phone-screen');
    screen.querySelector('.pp-call')?.remove();
    const el = document.createElement('section');
    el.className = 'pp-call';
    el.setAttribute('aria-label','文字电话');
    el.innerHTML = `
        <div class="pp-call-art"></div>
        <div class="pp-call-tools">${button('mini','chevron-up','向上收起通话')}${button('exit','arrow-right-from-bracket','退出小手机')}</div>
        <header><div class="pp-call-portrait"></div><div class="pp-call-identity"><strong>${escape(name)}</strong>
        <div class="pp-call-state" role="status"></div></div></header>
        <div class="pp-call-body">
        <button type="button" data-call="height" aria-label="展开字幕" aria-expanded="false"><span></span></button>
        <div class="pp-captions" role="log" tabindex="0"></div>
        <div class="pp-call-note" role="status"></div>
        <div class="pp-call-compose">
            <textarea rows="1" aria-label="电话发言" placeholder="说点什么…" enterkeyhint="send"></textarea>
            ${button('speak','arrow-up','说话')}</div>
        <footer>
            <div>${button('decline','phone','拒绝')}拒绝</div>
            <div>${button('sms','comment','短信回复')}短信回复</div>
            <div>${button('accept','phone','接听')}接听</div>
            <div>${button('roll','rotate-right','重新生成最后一句')}重说</div>
            <div>${button('hang','phone','挂断')}<span>挂断</span></div>
            <div>${button('pause','ellipsis','保持沉默，让对方继续')}沉默</div>
        </footer>
        </div>
        <aside><button type="button" data-call="expand" aria-label="展开与${escape(name)}的通话">
            <span class="pp-mini-face" aria-hidden="true">${icon('phone')}</span><b>${escape(name)}</b>
            <span class="pp-mini-meter" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
            <span class="pp-mini-time"></span>${icon('chevron-down')}</button>
        ${button('hang','phone','挂断')}</aside>`;
    screen.append(el);
    const find = sel => el.querySelector(sel);
    const control = a => find('[data-call="'+a+'"]');
    const portrait = find('.pp-call-portrait');
    portrait.textContent = Array.from(name)[0] || '☎';
    if (avatar || poster) {
        const img = new Image();
        img.alt = '';
        img.onload = () => {
            portrait.replaceChildren(img);
            find('.pp-mini-face').replaceChildren(img.cloneNode());
            find('.pp-call-art').replaceChildren(img.cloneNode());
            el.classList.add('has-poster');
        };
        img.onerror = () => {
            img.onerror = null;
            if (avatar && poster && avatar!==poster) img.src = avatar;
        };
        img.src = poster || avatar;
    }
    let state, stopRing, closed = false;
    const composer = root.querySelector('#pocket-phone-composer');
    const locked = composer.inert;
    composer.inert = true;
    const lines = find('.pp-captions'), input = find('textarea');
    const originals = [...screen.children].filter(e=> e!==el && !e.inert);
    function minimize(yes) {
        el.classList.toggle('mini',yes);
        for (const child of originals) child.inert = !yes;
        if (yes) input.blur();
        else lines.scrollTop = lines.scrollHeight;
        root.classList.toggle('pp-in-call',yes);
    }
    minimize(compact);
    let motion;
    function fold(up) {
        if (motion || closed) return;
        if (!el.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            minimize(up);
            return;
        }
        input.blur();
        if (!up) minimize(false);
        const frames = [
            {clipPath:'inset(0px 0% 0px round 0px)',opacity:1},
            {clipPath:'inset(6px 4% calc(100% - 56px) round 26px)',opacity:.45},
        ];
        motion = el.animate(frames, {duration:260,easing:'cubic-bezier(.35,0,.2,1)',direction:up?'normal':'reverse'});
        motion.onfinish = () => {
            motion = null;
            if (up && !closed) minimize(true);
        };
    }
    const tick = () => {
        const {phase, start} = state;
        const label = phase==='incoming' ? '来电' : phase==='dial' ? '正在呼叫…' : duration(Date.now()-start.connected);
        if (find('.pp-call-state').textContent !== label) {
            find('.pp-call-state').textContent = label;
            find('.pp-mini-time').textContent = label;
        }
    };
    const clock = setInterval(tick,500);
    let follow = true;
    lines.addEventListener('scroll', () => {
        if (lines.clientHeight) follow = lines.scrollHeight-lines.scrollTop-lines.clientHeight < 48;
    });
    const panel = find('.pp-call-body');
    const pin = new ResizeObserver(() => {
        if (follow) lines.scrollTop = lines.scrollHeight;
        // Keep the illustrated subject above the actual subtitle panel.
        el.style.setProperty('--call-body-size', panel.offsetHeight+'px');
    });
    pin.observe(lines);
    pin.observe(panel);
    function syncSend() {
        const stop = !!state?.busy && !input.value.trim();
        const b = control('speak');
        b.innerHTML = icon(stop?'stop':'arrow-up');
        b.title = stop?'打断':state?.busy?'打断并说话':'说话';
        b.setAttribute('aria-label',b.title);
        b.classList.toggle('stop',stop);
        b.disabled = !stop && !input.value.trim();
    }
    function update(next) {
        if (next.phase==='incoming' && (ring || vibrate) && !state) {
            stopRing = incomingAlerts(ring,vibrate);
        }
        if (next.phase!=='incoming') { stopRing?.(); stopRing = null; }
        state = next;
        el.dataset.phase = state.phase;
        find('aside [data-call="hang"]').setAttribute('aria-label', state.phase==='incoming'?'拒绝':'挂断');
        const talk = ['talk','ending'].includes(state.phase);
        find('footer span').textContent = talk?'挂断':'取消';
        control('hang').setAttribute('aria-label',talk?'挂断':'取消呼叫');
        control('roll').disabled = !state.canRoll;
        tick();
        const pinned = lines.scrollHeight-lines.scrollTop-lines.clientHeight < 65;
        const expanded = [...lines.querySelectorAll('details')].map(d=>d.open);
        if (lines.dataset.count !== String(state.lines.length) || !state.busy || find('.pp-live-cue')) {
            lines.innerHTML = '<section>'+state.lines.map(caption).join('')+'</section>';
        }
        lines.dataset.count = String(state.lines.length);
        lines.querySelectorAll('details').forEach((d,i)=>d.open=!!expanded[i]);
        if (pinned || state.lines.at(-1)?.role==='user') { follow = true; lines.scrollTop = lines.scrollHeight; }
        find('.pp-call-note').innerHTML = state.error ? escape(state.error)+' <button type="button" data-call="retry">重试</button>'
            : talk && state.busy ? '<div class="pp-sound-wave" aria-label="等待对方说话">'+ '<i></i>'.repeat(7)+'</div>' : '';
        syncSend();
    }
    function bind(actions) {
        function send() {
            if (closed || state.phase!=='talk') return;
            if (!input.value.trim()) return actions.stop();
            const text = input.value;
            input.value = '';
            actions.speak(text);
        }
        input.oninput = syncSend;
        input.onkeydown = e => {
            e.stopPropagation();
            if (e.key==='Enter' && !e.isComposing && !e.shiftKey) {
                e.preventDefault();
                if (input.value.trim()) send();
            }
        };
        el.onclick = e => {
            const action = e.target.closest('[data-call]')?.dataset.call;
            if (!action || closed) return;
            if (action==='height') {
                const tall = el.classList.toggle('tall');
                control('height').setAttribute('aria-expanded',String(tall));
                control('height').setAttribute('aria-label',tall?'收起字幕':'展开字幕');
            }
            else if (action==='hang' && state.phase==='incoming') actions.decline();
            else if (action==='mini') fold(true);
            else if (action==='expand') fold(false);
            else if (action==='exit') exit();
            else if (action==='speak') send();
            else actions[action]?.();
        };
    }
    function close(label, immediate) {
        closed = true;
        motion?.cancel();
        composer.inert = locked;
        stopRing?.();
        clearInterval(clock);
        pin.disconnect();
        for (const child of originals) child.inert = false;
        root.classList.remove('pp-in-call');
        if (immediate || el.classList.contains('mini')) return el.remove();
        el.dataset.phase = 'done';
        find('.pp-call-state').textContent = label;
        find('.pp-call-note').textContent = '';
        setTimeout(()=>el.remove(),750);
    }
    function preview(text,replace) {
        const pinned = lines.scrollHeight-lines.scrollTop-lines.clientHeight < 65;
        const section = lines.querySelector('section');
        const cues = [...section.querySelectorAll('.pp-live-cue')];
        if (!cues.length && replace) {
            const count = speechParts(callLine(state.lines.at(-1)).text).length || 1;
            for (let i=0; i<count; i++) section.lastElementChild?.remove();
        }
        const parts = speechParts(text);
        while (cues.length > parts.length) cues.pop().remove();
        parts.forEach((part,i) => {
            let cue = cues[i];
            if (!cue) {
                cue = document.createElement('div');
                cue.className = 'pp-cue peer pp-live-cue';
                section.append(cue);
            }
            if (cue.dataset.speech !== part) {
                cue.dataset.speech = part;
                cue.innerHTML = speechHtml(part);
            }
        });
        if (pinned) lines.scrollTop = lines.scrollHeight;
    }
    return { bind, update, preview, close };
}

export function settingsDialog(openModal, saved, preset, save) {
    const opts = preferences(saved,preset);
    const defaults = preferences({},preset);
    const select = (key,label,values) => '<label>'+label+'<select name="'+key+'">'+Object.entries(values).map(([k,v])=>
        '<option value="'+k+'" '+(opts[key]===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label>';
    const checkbox = (key,label) => '<label>'+label+'<input type="checkbox" name="'+key+'" '+(opts[key]?'checked':'')+'></label>';
    const fields = { invite:'电话邀请',mode:'通话模式',ambient:'环境音' };
    openModal({ title:'通话偏好', chatTool:'call-settings', okLabel:'保存',
        bodyHtml:'<div class="pp-call-settings">'+select('incoming','角色主动来电',{off:'关闭',asked:'仅在我提出时',natural:'自然判断',active:'更积极'})
            +select('answer','角色接听方式',{natural:'根据情境',always:'必定接听'})
            +checkbox('follow','拒接或未接后允许回应')+checkbox('sounds','显示环境音描述')+checkbox('ring','来电铃声')+checkbox('vibrate','来电振动（设备支持时）')
            +'<p>铃声和振动受浏览器及系统设置限制。纯文字通话。每次拨号、接听来电、发言或主动沉默都会请求一次模型。允许回应会在拒接或未接后额外请求一次。</p>'
            +'<strong>通话提示词</strong><p>逐项展开编辑，保存后对所有小手机预设生效。留空跟随当前预设。</p>'
            +Object.entries(fields).map(([key,label])=>'<details><summary>'+label+'</summary>'
                +'<textarea aria-label="'+label+'" rows="'+(key==='mode'?12:7)+'" name="'+key+'"></textarea>'
                +'<button type="button" data-reset="'+key+'" aria-label="恢复'+label+'默认值">恢复本项默认值</button></details>').join('')
            +'</div>',
        onOk() {
            const next = {...saved};
            for (const input of form.querySelectorAll('[name]')) {
                const key = input.name;
                const value = input.type==='checkbox' ? input.checked : input.value;
                if (value===opts[key] && !input.dataset.reset) continue;
                if (key==='mode') {
                    delete next.speech;
                    delete next.ending;
                }
                if (value===defaults[key] || (typeof value==='string' && !value.trim())) delete next[key];
                else next[key] = value;
            }
            save(next);
        },
    });
    const form = document.querySelector('#pp-modal .pp-call-settings');
    for (const area of form.querySelectorAll('textarea')) {
        area.value = opts[area.name];
        form.querySelector('[data-reset="'+area.name+'"]').onclick = () => {
            area.value = defaults[area.name];
            area.dataset.reset = 'true';
        };
    }
}
