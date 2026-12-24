// Library exports embed raster images. Only decode the header, even for large stickers.
function embeddedSticker(value) {
    const prefix = /^data:image\/(jpeg|jpg|png|gif|webp);base64,/i.exec(value);
    if (!prefix) return '';
    const data = value.slice(prefix[0].length);
    if (data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return '';
    const header = atob(data.slice(0, 16));
    switch (prefix[1].toLowerCase()) {
        case 'jpg':
        case 'jpeg': return header.startsWith('\xff\xd8\xff') ? value : '';
        case 'png': return header.startsWith('\x89PNG\r\n\x1a\n') ? value : '';
        case 'gif': return /^GIF8[79]a/.test(header) ? value : '';
        case 'webp': return header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP' ? value : '';
    }
}

export function stickerUrl(value) {
    if (typeof value !== 'string') return '';
    if (/^data:/i.test(value)) return embeddedSticker(value);
    if (!/^https?:\/\//i.test(value) || /[\s<>"\\]/.test(value)) return '';
    try {
        const url = new URL(value);
        return url.username || url.password ? '' : url.href;
    } catch {
        return '';
    }
}

export function stickerMeaning(value) {
    if (typeof value !== 'string' || /[<>\r\n]|:\/\/|data:image\/|\{\{|\}\}/i.test(value)) return '';
    return value.trim().replace(/\s+/g, ' ');
}

// The first description may follow a title on a separate line or in a
// single copied paragraph such as "这狗生表情包  无意义 [url](url) 比心 url".
function pastedRows(text) {
    const links = /!?\[([^\]\n]*)\]\(\s*(https?:\/\/[^\s)]+)\s*\)|<(https?:\/\/[^\s>]+)>|https?:\/\/[^\s<>]+/gi;
    const rows = [];
    let category = '';
    let start = 0;
    for (const link of text.matchAll(links)) {
        let label = text.slice(start, link.index).trim();
        start = link.index + link[0].length;
        const caption = link[1] && !/^https?:\/\//i.test(link[1]) ? link[1] : '';
        if (!rows.length) {
            const title = label.match(/^(.+?表情包|[^\n]+?)(?:[：:]?\s*\n\s*|\s{2,})/u)
                || label.match(/^(.+?表情包)[：:]?\s+/u);
            if (title) {
                category = title[1].trim();
                label = label.slice(title[0].length);
            } else if (caption && label) {
                category = label;
                label = '';
            }
        }
        const meaning = label.replace(/[：:]$/, '').trim() || caption;
        rows.push({ meaning, url: link[2] || link[3] || link[0], category });
    }
    if (!rows.length) throw new Error('请粘贴表情描述和对应的 http 或 https 图片链接。');
    if (text.slice(start).trim()) throw new Error('最后一条内容没有对应的图片链接，请检查后再导入。');
    return rows;
}

export function parseStickerImport(source, fileName = '') {
    const text = source.trim();
    let rows;
    if (fileName || text.startsWith('{') || /^\[\s*(?:\{|\])/.test(text)) {
        try {
            rows = JSON.parse(text);
        } catch {
            throw new Error('JSON 格式有误，请检查文件是否完整。');
        }
        if (Array.isArray(rows?.emojis)) {
            // "custom" is an image type in these exports, not the pack name.
            const category = rows.library?.name;
            rows = rows.emojis.map(emoji => ({
                category,
                meaning: typeof emoji?.description === 'string' && emoji.description.trim() ? emoji.description : emoji?.name,
                url: emoji?.url,
            }));
        }
        if (!Array.isArray(rows) || !rows.length) throw new Error('请选择含有表情的 JSON 数组或带有 emojis 列表的表情包库。');
    } else {
        rows = pastedRows(text);
    }
    return groupRows(rows, fileName.replace(/\.json$/i, '').trim() || '我的表情包');
}

function groupRows(rows, fallback) {
    const groups = new Map();
    rows.forEach((row, index) => {
        const meaning = stickerMeaning(row?.meaning);
        const url = stickerUrl(typeof row?.url === 'string' ? row.url.trim() : '');
        if (!meaning) throw new Error(`第 ${index + 1} 条需要纯文字描述，请检查是否缺少描述或混入了链接、标签。`);
        if (!url) throw new Error(`第 ${index + 1} 条图片无效，请使用 HTTP(S) 链接或内嵌的 JPEG、PNG、GIF、WebP 图片。`);
        const name = (typeof row.category === 'string' && row.category.trim()) || fallback;
        if (!groups.has(name)) groups.set(name, new Map());
        groups.get(name).set(meaning, { meaning, url });
    });
    return Array.from(groups, ([name, items]) => ({ name, items: [...items.values()] }));
}

export function restoreStickerPacks(packs) {
    if (!Array.isArray(packs)) throw new Error('表情包备份格式有误。');
    return packs.map(pack => {
        if (typeof pack?.name !== 'string' || !pack.name.trim() || !Array.isArray(pack.items) || !pack.items.length) {
            throw new Error('表情包备份缺少名称或图片。');
        }
        const [clean] = groupRows(pack.items.map(item => ({ meaning: item?.meaning, url: item?.url })), pack.name.trim());
        return clean;
    });
}

// Reimporting a pack updates matching entries and retains its other pictures.
// Packs are ordered by import time, newest first, for unambiguous lookup.
export function mergeStickerPacks(current, incoming) {
    const remaining = new Map(current.map(pack => [pack.name, pack]));
    const merged = incoming.map(pack => {
        const previous = remaining.get(pack.name);
        remaining.delete(pack.name);
        if (!previous) return pack;
        const items = new Map(previous.items.map(item => [item.meaning, item]));
        for (const item of pack.items) items.set(item.meaning, item);
        return { name: pack.name, items: [...items.values()] };
    });
    return [...merged, ...remaining.values()];
}

// Each character and the user's picker have separate opt-out lists.
// Newly imported packs start enabled for both sides.
export function disabledStickerPacks(override) {
    return new Set(Array.isArray(override?.disabledStickerPacks) ? override.disabledStickerPacks : []);
}

export function setStickerPackEnabled(override, name, enabled) {
    const disabled = disabledStickerPacks(override);
    if (enabled) disabled.delete(name);
    else disabled.add(name);
    if (disabled.size) override.disabledStickerPacks = [...disabled];
    else delete override.disabledStickerPacks;
}

export function removeStickerPack(settings, name) {
    settings.stickerPacks = settings.stickerPacks.filter(pack => pack.name !== name);
    for (const override of [settings.userStickerSettings, ...Object.values(settings.characterOverrides || {})]) {
        if (override?.disabledStickerPacks?.includes?.(name)) setStickerPackEnabled(override, name, true);
    }
}

export function enabledStickerPacks(packs, override) {
    const disabled = disabledStickerPacks(override);
    return packs.filter(pack => !disabled.has(pack.name) && pack.items.length);
}

export function stickerCatalog(packs, override) {
    const catalog = new Map();
    for (const pack of enabledStickerPacks(packs, override)) {
        for (const { meaning, url } of pack.items) {
            if (!catalog.has(meaning)) catalog.set(meaning, url);
        }
    }
    return catalog;
}
