import packs, { nightStyles } from './theme-packs.js';

// A library belongs to one Tavern settings profile. Large files stay out of settings.json.
const FORMAT = 'pocket-phone-theme';
const idPattern = /^[a-z][a-z0-9_-]{0,47}$/;
const hex = /^#[0-9a-f]{6}$/i;
const validId = id => typeof id === 'string' && idPattern.test(id) && !(id in Object.prototype);
const validLabel = name => typeof name === 'string' && name.trim() && name.length <= 48 && !/[<>&"'\/\\\x00-\x1f]/.test(name);
const fail = message => { throw new Error(message); };
const custom = new Map();
const originals = new Map();
const themeLimit = 2 * 1024 * 1024;

const xpPalette = `
#pocket-phone-root[data-skin][data-screen][data-recolored] {
    --win-bar: linear-gradient(100deg,var(--pp-depth),var(--pp-swatch) 49%,color-mix(in srgb,var(--pp-swatch) 52%,white));
    --ios-blue: var(--pp-depth);
    --ios-out: var(--pp-depth);
    --pp-preset-accent: var(--pp-depth);
    --win-paper: color-mix(in srgb,var(--pp-swatch) 11%,#f6f5ee);
    --pp-bg: var(--win-paper);
}`;

export function readTheme(raw) {
    if (!raw || raw.format !== FORMAT || raw.schemaVersion !== 1) fail('不支持的美化包格式或版本');
    if (!validId(raw.id) || !validLabel(raw.name)) fail('美化名称或编号无效');
    const { id, name } = raw;
    const options = {};
    const source = raw.options || {};
    if (validId(source.font)) options.font = source.font;
    if (typeof source.palette === 'string' && (validId(source.palette) || hex.test(source.palette))) options.palette = source.palette;
    if (typeof source.dark === 'boolean') options.dark = source.dark;
    if (typeof source.color==='string' && hex.test(source.color)) options.color = source.color;
    if (validId(source.fabric)) options.fabric = source.fabric;
    if (Number.isFinite(source.fontScale)) options.fontScale = Math.min(140, Math.max(80,source.fontScale));
    const pack = {format: FORMAT, schemaVersion: 1, id, name, options};
    if (raw.bubbles) {
        pack.bubbles = {};
        for (const key of ['user','char']) if (typeof raw.bubbles[key] === 'string' && hex.test(raw.bubbles[key])) pack.bubbles[key] = raw.bubbles[key];
    }
    if (raw.profile === true) return {...pack,profile:true};
    const {base='ios',messages='grouped',header='standard',title='小手机',css,preview=['#ecf0fc','#ffffff','#cae5fa','#43609f']} = raw;
    if (!['ios','plain'].includes(base) || !['grouped','transcript','receipts'].includes(messages)
        || !['standard','compact'].includes(header) || !validLabel(title)) fail('本版本不支持该布局');
    if (!Array.isArray(preview) || preview.length !== 4 || !preview.every(c=>typeof c==='string' && hex.test(c))) fail('预览配色无效');
    if (typeof css !== 'string' || !css.trim() || css.length > themeLimit) fail('没有有效的样式内容');
    // Accept inline image data only. Reject escapes, imports and string-based image sources.
    const plain = css.replace(/url\("data:image\/(?:png|webp|jpeg|svg\+xml);base64,[a-z0-9+/]+=*"\)/gi,'');
    if (/\\|@(?!container\s)|(?:url|src|image|image-set|cross-fade|element|paint|expression|attr)\s*\(|-moz-binding|behavior\s*:|position\s*:\s*fixed|<\/style/i.test(plain)) fail('仅支持本地样式与内嵌图片，不能引用外部资源或脚本');
    Object.assign(pack,{base,messages,header,title,css,preview,version:String(raw.version || '1').slice(0,30)});
    // Also cover an older exported copy in the local library. A user edit,
    // even under the same ID, must keep its own stylesheet.
    if (base === 'ios' && nightStyles[id]) {
        const day = packs.find(p => p.id === id).css;
        const fullDay = id === 'win7' ? day + xpPalette : day;
        if (css === day || css === fullDay) {
            pack.css = fullDay + nightStyles[id];
            pack.version = '1.1.0';
        }
    }
    if (typeof raw.orb==='string' && /^data:image\/png;base64,[a-z0-9+/]+=*$/i.test(raw.orb)) pack.orb = raw.orb;
    if (raw.colors) {
        const entries = Object.entries(raw.colors);
        if (!entries.length || entries.length > 6 || !entries.every(([key,v])=>validId(key) && Array.isArray(v) && v.length===3 && validLabel(v[0]) && v.slice(1).every(c=>typeof c==='string' && hex.test(c)))) fail('主题配色无效');
        pack.colors = Object.fromEntries(entries);
    }
    return pack;
}

function scopedStyle(pack) {
    // Parse outside the document and serialize individual style rules before scoping.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(pack.css);
    if (!sheet.cssRules.length) fail('样式为空或无法解析');
    function inspect(rules) {
        for (const rule of rules) {
            if (!['CSSStyleRule','CSSContainerRule','CSSNestedDeclarations'].includes(rule.constructor.name)) fail('不支持的样式规则');
            if (rule.cssRules) inspect(rule.cssRules);
        }
    }
    inspect(sheet.cssRules);
    const text = Array.from(sheet.cssRules,r=>r.cssText.replaceAll('#pocket-phone-root',':scope#pocket-phone-root')).join('\n');
    const safe = '@scope (#pocket-phone-root[data-skin="'+pack.id+'"]) to (.pp-theme-page) {' + text + '}';
    sheet.replaceSync(safe);
    if (sheet.cssRules.length !== 1 || sheet.cssRules[0].constructor.name !== 'CSSScopeRule') fail('请升级浏览器以支持隔离美化');
    return safe;
}

const packaged = new Map(packs.map(raw => [raw.id, readTheme(raw)]));
// A portable pack is one complete look. The gallery groups related looks and
// keeps their original file IDs for imports, exports and local replacements.
export function themeFamily(id) {
    return id === 'pink-retro' ? 'ios-retro' : id;
}

export function themeAsset(id, settings) {
    if (id !== 'ios-retro') return id;
    return settings.phoneTheme === 'pink-retro' || settings.phoneAppearance?.[id]?.palette === 'pink'
        ? 'pink-retro' : id;
}

export function mergeRetroPreferences(settings) {
    if (settings.phoneTheme !== 'pink-retro') return;
    const prefs = settings.phoneAppearance ??= {};
    prefs['ios-retro'] = {...prefs['ios-retro'], ...prefs['pink-retro'], palette:'pink'};
    const colors = settings.bubbleColors?.themes;
    if (colors?.['pink-retro']) colors['ios-retro'] = {...colors['pink-retro']};
    settings.phoneTheme = 'ios-retro';
}

const xp = packaged.get('win7');
xp.colors = {
    classic: ['经典蓝','#1054b8','#082879'],
    olive: ['橄榄绿','#739240','#344e1f'],
    silver: ['银灰紫','#8482a3','#474565'],
};
export const bundledThemes = [...packaged.values()].map(({id, name, base}) => ({
    id, name, font:'default', layout:base==='ios'?'ios':id,
}));
export function importedTheme(id) { return custom.get(id)?.pack ?? packaged.get(id); }

// Keep gallery artwork independent of the currently loaded stylesheet. A local
// replacement with different CSS must still get its own portable preview.
export function themeThumbnail(pack) {
    const original = packaged.get(pack.id);
    const bundled = original && pack.messages === original.messages &&
        (pack.css === original.css || packs.some(p => p.id === pack.id && p.css === pack.css));
    const kind = bundled ? pack.id : pack.messages;
    // The portable files use approximate swatches. Match their actual chat colours.
    if (kind === 'pink-retro') return {kind, colors: ['#fffcfa','#dce7f9','#f8dce9','#304f9d']};
    if (kind === 'win7') return {kind, colors: ['#ffffff','#b6191c','#073fa8','#1054b8']};
    return {kind, colors: pack.preview};
}

export function applyImported(root,id) {
    root.dataset.skin = id;
    const active = custom.get(id);
    const pack = packaged.get(id);
    let style = root.querySelector('style[data-pp-active]');
    if (!active && !pack) { style?.remove(); return; }
    // Shipped styles are local assets. User files always pass through scopedStyle.
    const css = active ? active.style : pack.css;
    if (!style) {
        style = document.createElement('style');
        style.dataset.ppActive = '';
        root.append(style);
    }
    if (style.textContent !== css) style.textContent = css;
}

function records(owner, op, value) {
    return new Promise((resolve,reject)=>{
        const open = indexedDB.open('pocket-phone-appearance',1);
        open.onupgradeneeded = () => open.result.createObjectStore('assets',{keyPath:'key'}).createIndex('owner','owner');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const db = open.result;
            const tx = db.transaction('assets', op==='list'?'readonly':'readwrite');
            const store = tx.objectStore('assets');
            const key = owner + ':' + value?.kind + ':' + value?.id;
            const req = op==='list' ? store.index('owner').getAll(owner)
                : op==='delete' ? store.delete(key) : store.put({...value,owner,key});
            tx.oncomplete = () => { db.close(); resolve(req.result); };
            tx.onabort = () => { db.close(); reject(tx.error); };
        };
    });
}

function download(name,blob) {
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = name.replace(/[\\/:*?"<>|]/g,'_');
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
}

function themeName(file) {
    return file.name.replace(/\.[^.]+$/,'').replace(/[<>&"'\/\\\x00-\x1f]/g,'').trim().slice(0,40) || '自定义美化';
}

// One floating action group for all cards, outside the scrolling list. Keeping
// it inside the phone also works in WebViews without the Popover API.
function themeActions(page) {
    const panel = page.querySelector('.pp-theme-inner');
    const tools = panel.querySelector('.pp-library-actions');
    let active, listeners;
    function close() {
        if (!active) return;
        listeners.abort();
        active.setAttribute('aria-expanded','false');
        active = null;
        tools.hidden = true;
    }
    function open(button, id, name, removable) {
        if (!button.isConnected || !button.getClientRects().length || active === button) return;
        close();
        active = button;
        for (const action of tools.querySelectorAll('button')) {
            action.hidden = action.dataset.library !== 'export' && !removable;
            action.dataset.entry = id;
            action.setAttribute('aria-label',action.textContent.trim()+' '+name);
        }
        tools.hidden = false;
        button.setAttribute('aria-expanded','true');
        const rect = button.getBoundingClientRect();
        const bounds = panel.getBoundingClientRect();
        const below = rect.bottom + 5;
        const y = below + tools.offsetHeight <= bounds.bottom ? below : rect.top - tools.offsetHeight - 5;
        tools.style.left = Math.max(4,rect.right - bounds.left - tools.offsetWidth)+'px';
        tools.style.top = Math.max(4,Math.min(y - bounds.top, bounds.height - tools.offsetHeight - 4))+'px';

        listeners = new AbortController();
        const options = {capture:true,signal:listeners.signal};
        document.addEventListener('pointerdown',e=>{
            if (!tools.contains(e.target)) close();
        },options);
        document.addEventListener('focusin',e=>{
            if (!tools.contains(e.target) && e.target !== button) close();
        },options);
        document.addEventListener('keydown',e=>{
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
                button.focus({preventScroll:true});
            }
        },options);
        page.addEventListener('scroll',close,options);
        window.addEventListener('resize',close,options);
    }
    tools.addEventListener('click',e=>{
        if (!e.target.closest('button')) return;
        const origin = active;
        close();
        origin?.focus({preventScroll:true});
    });

    function bind(button, id, name, removable) {
        button.setAttribute('aria-controls', tools.id);
        button.setAttribute('aria-expanded','false');
        button.setAttribute('aria-description',removable ? '长按、右键或按 Shift+F10 导出、改名或删除' : '长按、右键或按 Shift+F10 导出');
        let timer, held = false;
        const cancel = () => clearTimeout(timer);
        const show = () => {
            cancel();
            open(button, id, name, removable);
        };
        button.addEventListener('pointerdown',e=>{
            cancel();
            held = false;
            if (!e.isPrimary || e.button !== 0) return;
            const {clientX:x,clientY:y} = e;
            button.onpointermove = event=>{
                if (Math.hypot(event.clientX-x,event.clientY-y)>9) cancel();
            };
            timer = setTimeout(()=>{held=true; show();},520);
        });
        for (const type of ['pointerup','pointercancel','pointerleave']) button.addEventListener(type,cancel);
        button.addEventListener('click',e=>{
            if (!held || !e.detail) return;
            held = false;
            e.preventDefault();
            e.stopPropagation();
        });
        button.addEventListener('contextmenu',e=>{
            e.preventDefault();
            if (e.pointerType === 'touch') held = true;
            show();
            if (!e.detail && !held) tools.firstElementChild.focus({preventScroll:true});
        });
        button.addEventListener('keydown',e=>{
            if (e.key==='ContextMenu' || (e.shiftKey && e.key==='F10')) {
                e.preventDefault();
                show();
                tools.firstElementChild.focus({preventScroll:true});
            }
        });
    }
    return {bind, close};
}

export function bindLibrary({root, page, themes, faces, palettes, getSettings, save, paint, template}) {
    const status = page.querySelector('.pp-library-status');
    const actions = themeActions(page);
    function report(message) {
        status.textContent = message;
        if (globalThis.toastr) globalThis.toastr.info(message, '', {escapeHtml:true});
    }
    const owner = () => getSettings().appearanceLibraryId ??= Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,'0')).join('');
    const persist = (value,op='put') => records(owner(),op,value);
    const builtIn = id => themes.find(t=>t.id===id && !t.imported);
    function render(rebuild=true) {
        if (rebuild) {
            actions.close();
            const fragment = document.createElement('template');
            fragment.innerHTML = template();
            page.querySelector('.pp-styles').replaceChildren(...fragment.content.querySelector('.pp-styles').children);
        }
        for (const btn of page.querySelectorAll('button[data-style]')) {
            const id = themeAsset(btn.dataset.style, getSettings());
            const pack = importedTheme(id);
            if (pack) {
                if (id !== btn.dataset.style && custom.has(id)) {
                    btn.querySelector('.pp-style-name > span').firstChild.textContent = pack.name;
                }
                const mini = btn.querySelector('.pp-mini-screen');
                const {kind, colors} = themeThumbnail(pack);
                mini.dataset.sampleSkin = kind;
                const keys = ['wall','char','user','bar'];
                colors.forEach((value,i) => mini.style.setProperty('--mini-'+keys[i],value));
            }
            actions.bind(btn,id,themes.find(t=>t.id===id).name,custom.has(id));
        }
        if (rebuild) paint();
    }
    function installTheme(pack,style) {
        const {id,name} = pack;
        const i = themes.findIndex(t=>t.id===id);
        if (i>=0 && !themes[i].imported) originals.set(id,{theme:themes[i],colors:palettes[id]});
        const entry = {id,name,font:'default',layout:pack.base==='ios'?'ios':id,imported:true};
        if (i>=0) themes[i]=entry; else themes.push(entry);
        if (pack.colors) palettes[id]=Object.keys(pack.colors); else delete palettes[id];
        custom.set(id,{pack,style});
    }
    async function restore() {
        const key=getSettings().appearanceLibraryId;
        if (!key) return;
        const rows=await records(key,'list');
        if (!root.isConnected || key !== getSettings().appearanceLibraryId) return;
        for (const row of rows) {
            try {
                if (row.kind==='theme') {
                    const pack=readTheme(row.pack);
                    if (pack.profile || (builtIn(pack.id) && !packaged.has(pack.id))) continue;
                    installTheme(pack,scopedStyle(pack));
                }
            } catch { report('部分本地资源加载失败，请重新导入'); }
        }
        if (rows.length) { render(); save(true); }
    }

    async function importTheme(file) {
        if (file.size>themeLimit) fail('主题文件超过 2 MB');
        const cssOnly = /\.css$/i.test(file.name);
        const raw = await file.text();
        const pack = readTheme(cssOnly ? {format:FORMAT,schemaVersion:1,id:'custom-'+Date.now(),name:themeName(file),css:raw} : JSON.parse(raw));
        const {id,name,options} = pack;
        if (pack.profile) {
            if (!builtIn(id) || packaged.has(id)) fail('当前版本没有对应的内置主题');
            if (!confirm('将外观设置应用到内置主题「'+builtIn(id).name+'」？')) return;
        } else {
            if (builtIn(id) && !packaged.has(id)) fail('编号与内置美化冲突，请更改美化包编号');
            const style = scopedStyle(pack);
            const notice = custom.has(id) ? '将更新已导入的同编号主题。'
                : packaged.has(id) ? '将优先使用导入版，删除导入版即可恢复内置样式。' : '';
            if (!confirm('导入「'+name+'」并应用？仅安装可信来源的美化。'+notice)) return;
            await persist({kind:'theme',id,pack});
            installTheme(pack,style);
        }
        const settings=getSettings();
        const prefs=settings.phoneAppearance ??= {};
        const family = themeFamily(id);
        prefs[family] = {...prefs[family],...options};
        if (family === 'ios-retro') prefs[family].palette = id === 'pink-retro' ? 'pink' : 'green';
        if (pack.bubbles && settings.bubbleColors?.version===3) (settings.bubbleColors.themes ??= {})[family]={version:2,...pack.bubbles};
        settings.phoneTheme=family;
        render(); save();
        report(options.font && !faces.some(f=>f[0]===options.font) ? '主题已导入，缺少的字体将使用默认字体' : '已应用「'+name+'」');
    }
    async function exportEntry(id) {
        const theme=themes.find(t=>t.id===id);
        const pack=importedTheme(id);
        const s=getSettings();
        const family = themeFamily(id);
        const out=readTheme({...pack,format:FORMAT,schemaVersion:1,id,name:theme.name,profile:!pack,
            options:s.phoneAppearance?.[family] || {},bubbles:s.bubbleColors?.themes?.[family]});
        download(theme.name+'.json',new Blob([JSON.stringify(out,null,2)],{type:'application/json'}));
        report(pack?'美化已导出':'已导出内置主题配置，需在包含此主题的版本使用');
    }
    async function manage(action,kind,id) {
        if (kind!=='theme') return;
        if (action==='export') return exportEntry(id);
        const item=importedTheme(id);
        if (!custom.has(id)) return;
        if (action==='rename') {
            const name=prompt('输入新名称',item.name)?.trim();
            if (!name || name===item.name) return;
            if (!validLabel(name)) fail('名称过长或含特殊字符');
            const pack={...item,name};
            await persist({kind,id,pack});
            installTheme(pack,custom.get(id).style);
        } else if (action==='delete') {
            if (!confirm('删除「'+item.name+'」？'+(originals.has(id)?'将恢复内置版本。':''))) return;
            await persist({kind,id},'delete');
            const s=getSettings();
            custom.delete(id);
            const i=themes.findIndex(t=>t.id===id);
            const original=originals.get(id);
            if (original) {
                themes[i]=original.theme;
                originals.delete(id);
                if (original.colors) palettes[id]=original.colors; else delete palettes[id];
            } else {
                themes.splice(i,1);
                delete palettes[id];
                if (s.phoneTheme===id) s.phoneTheme='ink';
                delete s.phoneAppearance?.[id];
                delete s.bubbleColors?.themes?.[id];
            }
        }
        render(); save();
    }
    render(false);
    const ready=restore().catch(()=>report('无法读取本地美化库，请检查浏览器存储权限'));
    let busy=false;
    async function run(fn) {
        if (busy) return;
        busy=true;
        try { await ready; await fn(); }
        catch (e) { report(e instanceof SyntaxError ? '无法解析美化文件' : '操作失败，请检查文件与存储空间。'+(e.message || '').slice(0,100)); }
        finally { busy=false; }
    }
    page.addEventListener('click',e=>{
        const btn=e.target.closest('[data-library]');
        if (!btn) return;
        if (btn.dataset.library==='import') page.querySelector('input[data-import="'+btn.dataset.kind+'"]').click();
        else run(()=>manage(btn.dataset.library,btn.dataset.kind,btn.dataset.entry));
    });
    page.addEventListener('change',e=>{
        const input=e.target;
        if (input.dataset.import!=='theme') return;
        const file=input.files?.[0];
        input.value='';
        if (file) run(()=>importTheme(file));
    });
    return render;
}
