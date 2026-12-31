import { applyImported, bindLibrary, importedTheme, bundledThemes, mergeRetroPreferences, themeAsset, themeFamily, themeThumbnail } from './appearance-library.js';
// Scalable pen strokes, shared by the home screen and the conversation toolbar.
const appFrame = `
    <path class="pp-tile" stroke-width="1.85" d="M23 4Q47 3 66 4.1C79 4.4 84 11 84.4 23Q85 43 84.2 66C84 79 77 84 64 84.3L24 84C10 84.2 4.5 78 4 66Q3 46 4 22C4.2 11 10 4.2 23 4Z"/>
    <path stroke-width="1" d="M7.3 19Q8.4 11.1 15.1 8.5M80.8 70Q79.8 76.3 73.2 79.2"/>`;

const apps = {
    sms: ['短信', `
        <path fill="currentColor" d="M50 35C74 31 79 54 63 62L64 70L54 65Q37 67 34 54"/>
        <path class="pp-paper" d="M41 20C14 18 10 43 24 52L21 62L34 56C67 60 72 21 41 20Z"/>
        <g fill="currentColor" stroke="none"><circle cx="29.5" cy="38.5" r="2.7"/><circle cx="39.5" cy="38" r="2.8"/><circle cx="49.4" cy="37.8" r="2.6"/></g>
        <path stroke-width="1.7" d="M61 22l3-5m1 9 6-2"/>`],
    roster: ['最近对话', `
        <g transform="rotate(-5 44 44)">
            <path fill="currentColor" d="M26 24Q26 21 31 21H64Q68 21 68 26V65Q68 70 63 70H30Q26 70 26 66Z"/>
            <path class="pp-paper" d="M23 23Q23 18 28 18Q44 17 59 18Q64 18 64 23V62Q64 66 59 66H28Q23 66 23 62Z"/>
            <path stroke-width="4" d="M18 29h10M18 42h10M18 56h10"/>
            <path d="M45 29C37 29 37 42 45 42C54 42 54 29 45 29Z"/>
            <path fill="currentColor" d="M34 54C35 42 55 42 56 54Q45 55 34 54Z"/>
            <path stroke-width="1.4" d="M37 60h16"/>
        </g>`],
    api: ['API 设置', `
        <g transform="rotate(25 44 44)">
            <path stroke-width="4" d="M37 30V18M51 30V18"/>
            <path d="M30 34C29 48 34 53 44 53C55 53 58 45 58 34Z"/>
            <path fill="currentColor" d="M29 29H59Q62 29 61 35Q45 36 27 35Q26 29 29 29ZM40 53H48L47 58H41Z"/>
            <path d="M44 58Q44 72 58 66T73 68"/>
            <path stroke-width="1.5" d="M34 39q0 6 5 8M22 20l-5-4m4 11-7 1m61 8-5 4m2 3 7 1"/>
        </g>`],
    preset: ['预设', `
        <path d="M21 28Q44 27 67 28M21 44Q48 45 68 43M21 59Q40 60 67 59"/>
        <path class="pp-paper" d="M35 21C26 21 26 35 35 35C44 35 44 21 35 21ZM39 53C30 52 30 66 39 66C48 66 48 53 39 53Z"/>
        <path fill="currentColor" d="M55 37C46 37 46 51 55 51C64 51 64 37 55 37Z"/>
        <path stroke-width="1.4" d="M32 28l3-3m-1 5 4-4m-2 34 4-4m-1 6 3-3"/>`],
    stickers: ['表情包', `
        <g transform="rotate(-7 44 44)">
            <path class="pp-paper" d="M68 44C68 26 58 18 43 18C10 18 10 68 42 68Q48 68 53 65L67 50Z"/>
            <path fill="currentColor" d="M52 65Q55 58 51 51Q60 54 67 50Z"/>
            <path stroke-width="3.8" d="M34 35v3M51 35v3"/>
            <path d="M32 46Q42 60 53 45"/>
            <path stroke-width="1.7" d="M22 18l-3-5m-1 10-6-2M70 28l5-3"/>
        </g>`],
    theme: ['主题', `
        <path d="M64 48C68 53 64 60 57 64C40 74 16 62 18 42C19 25 36 16 50 20C60 22 65 30 59 35Q53 39 57 43"/>
        <g fill="currentColor" stroke="none"><circle cx="31" cy="35" r="4.1"/><circle cx="42.5" cy="29" r="3.8"/><circle cx="28" cy="48" r="4.3"/><circle cx="37.5" cy="58" r="3.9"/></g>
        <path d="M50 46Q68 18 73 18Q78 19 56 50Z"/>
        <path fill="currentColor" d="M51 46C43 45 47 55 43 57Q54 58 56 50Z"/>
        <path stroke-width="1.4" d="M23 26l-4-4m10 0-2-6"/>`],
};

const marks = {
    settings: '<path d="M10 2h4l.7 2.8 2.1 1.3 2.8-.8 2 3.5-2.1 2v2.4l2.1 2-2 3.5-2.8-.8-2.1 1.3L14 22h-4l-.7-2.8-2.1-1.3-2.8.8-2-3.5 2.1-2v-2.4l-2.1-2 2-3.5 2.8.8 2.1-1.3Z"/><circle cx="12" cy="12" r="3.6"/>',
    home: '<path d="M2.6 12Q7.5 7 12 3.6Q17 7 21.5 12M5 10.2L5.3 19Q5.3 20.6 7 20.5H10V15Q12 14.6 14 15V20.6L18 20.5Q19 20.4 19 19V10.2"/>',
    exit: '<path d="M13 7V4Q13 3 12 3L4.5 3.3Q3 3.3 3 5V19Q3 21 5 21L12 20.8Q13 20.8 13 19V17M8 12Q15 11.7 21.5 12M17 7.4L21.5 12L17 16.4"/>',
    back: '<path d="M10 5 3 12l7 7M3 12h18"/>',
    preset: '<path d="M3 5h3m5 0h10M3 12h10m5 0h3M3 19h5m5 0h8"/><circle cx="8.5" cy="5" r="2.5"/><circle cx="15.5" cy="12" r="2.5"/><circle cx="10.5" cy="19" r="2.5"/>',
    check: '<path d="M4 12L9.5 17.7Q15 11 20 6"/>',
    picker: '<path d="M5 19l-2 2 1-5L15 5l4 4-11 11-3-1ZM12 5l7 7M15 6l3-3q3-2 4 2l-4 4"/>',
    more: '<path d="M4 12.3Q12 11.7 20 12M12.2 4Q11.7 13 12 20"/>',
    plane: '<path d="M2 10.3Q12 6.6 21 3L17.6 21L10 15.3L7 18.3L7.2 12.8Z M7.2 12.8L16 7.4L10 15.3"/>',
};

function svg(size, drawing, weight) {
    return `<svg aria-hidden="true" focusable="false" viewBox="0 0 ${size}" fill="none" stroke="currentColor"
        stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>`;
}

export function penIcon(name) {
    return svg('24 24', marks[name], 1.8);
}

// A continuous edge around each stamp. The corners stay square between the perforations.
function stampPath(columns, rows, step, depth) {
    let path = 'M4 4';
    for (const [dx, dy, count] of [[1, 0, columns], [0, 1, rows], [-1, 0, columns], [0, -1, rows]]) {
        const gap = step / 4;
        const flat = `l${dx * gap} ${dy * gap}`;
        path += (flat + `q${dx * gap - dy * depth} ${dy * gap + dx * depth} ${dx * gap * 2} ${dy * gap * 2}` + flat).repeat(count);
    }
    return path + 'Z';
}

function stationeryFrames() {
    return `
        <pattern id="pp-checks" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M0 0H20V20" fill="none" stroke="#fffef1" stroke-width="3"/>
        </pattern>
        <pattern id="pp-gingham" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M6 0V24M0 6H24" stroke="#fffaf0" stroke-width="12" opacity=".43"/>
        </pattern>
        <g id="pp-post-frame">
            <path class="pp-stamp-rim" d="${stampPath(8, 8, 11, 5.5)}"/>
            <path class="pp-stamp-center" d="M13 13Q46 12 83 13L82.8 83Q47 82 13 83Z"/>
        </g>
        <g id="pp-tea-frame">
            <path class="pp-stamp-rim" d="M40 6Q48 0 56 6Q60 10 66 9Q78 8 81 19Q82 24 87 27Q95 33 91 43Q89 48 92 55Q96 64 87 70Q81 73 80 79Q77 88 67 87Q61 86 55 91Q48 96 40 90Q36 86 30 87Q18 88 15 77Q14 73 9 69Q1 64 5 54Q7 49 4 42Q0 32 10 26Q15 23 16 17Q19 8 29 9Q35 10 40 6Z"/>
            <circle class="pp-stamp-center" cx="48" cy="48" r="37"/>
        </g>`;
}

const gardenColors = [
    ['rose', '草莓粉'], ['honey', '奶油黄'], ['sage', '抹茶绿'], ['sky', '晴空蓝'], ['lilac', '香芋紫'],
];

function colorFlower() {
    return svg('40 40', `<path d="M12 10C12 -1 28 -1 28 10C39 6 44 22 33 25C40 34 26 43 20 33C14 43 0 34 7 25C-4 22 1 6 12 10Z"/>
        <circle cx="20" cy="20" r="5"/><path d="M13 20l5 5 10-11"/>`, 1);
}

function gardenPalette() {
    return `<div class="pp-garden-colors" role="group" aria-label="小熊花园配色">
        ${gardenColors.map(([id, name]) => `
            <button type="button" data-fabric="${id}" title="${name}" aria-label="${name}">
                ${colorFlower()}
            </button>`).join('')}
    </div>`;
}

function gardenWidgets() {
    const dots = [1, 2, 4, 5, 7, 8, 10, 11].map(i =>
        `<circle cx="90" cy="35" r="2.3" transform="rotate(${i * 30} 90 90)"/>`).join('');
    return `
        <div class="pp-garden-clock" aria-hidden="true">
            <svg viewBox="0 0 180 180" fill="#fffdf4">
                <path id="pp-petal-clock" d="M66 20C79 -3 102 -2 114 20C140 11 160 31 155 55C182 63 185 90 167 106C181 131 164 153 139 151C135 177 106 184 90 165C70 185 45 174 41 151C12 152 0 128 13 106C-6 88 1 63 24 55C19 29 41 12 66 20Z"/>
                <use href="#pp-petal-clock" transform="translate(4.5 4.5) scale(.95)" class="pp-clock-seam"/>
                ${dots}
                <g font-size="19" text-anchor="middle" font-weight="bold">
                    <text x="90" y="40">12</text><text x="149" y="96">3</text>
                    <text x="90" y="155">6</text><text x="31" y="96">9</text>
                </g>
                <g stroke-linecap="round">
                    <path class="pp-second" stroke="#f5a18a" stroke-width="2.8" d="M90 100V40"/>
                    <path class="pp-hour" stroke="#ffdd97" stroke-width="6" d="M90 93V52"/>
                    <path class="pp-minute" stroke="#fffef4" stroke-width="5" d="M90 94V39"/>
                    <circle cx="90" cy="90" r="5.6"/>
                </g>
            </svg>
        </div>
        <div class="pp-garden-picture" aria-hidden="true"></div>
        <button type="button" class="pp-app pp-garden-only" data-tab="character-voice"><span>音色</span></button>
        <button type="button" class="pp-app pp-garden-only" data-tab="memory"><span>记忆</span></button>`;
}

// Small brush alphabet for the English month headings. No remote font dependency.
const brush = {
    J: [13, 'M1 15C0 24 12 21 11 12L10 2M5 3Q9 2 14 2'],
    F: [13, 'M1 20Q4 11 3 3M1 4Q6 2 14 3M1 12L10 11'],
    M: [19, 'M1 20L3 4Q4 0 5 4L10 16L15 4Q16 1 17 4L18 20'],
    A: [16, 'M1 20C1 9 5 1 11 3Q14 4 14 19M0 13Q7 12 16 12'],
    S: [14, 'M11 7C16-1 1 1 3 7C4 10 14 11 12 16C10 22 0 21 1 16'],
    O: [16, 'M10 3C-1 0 -2 22 8 20C17 19 16 2 9 3'],
    N: [16, 'M2 20L2 4Q2 0 5 5L13 19Q15 22 14 16L14 2'],
    D: [16, 'M3 4L3 19M0 5C15-6 24 19 2 20'],
    a: [11, 'M9 12C5 5 -2 19 4 20Q7 20 9 11Q8 23 12 18'],
    b: [11, 'M2 16Q9 3 5 2C1 2 0 20 4 20C12 21 13 5 5 12L2 16'],
    c: [10, 'M8 12C6 5 -2 18 4 20Q7 21 11 17'],
    e: [10, 'M2 16C12 15 8 5 3 12C-1 19 5 24 11 17'],
    g: [11, 'M9 12C6 5 -2 19 4 20Q7 20 9 11C10 31 -1 29 1 25Q3 22 12 17'],
    h: [11, 'M2 14C12 0 -1 -5 2 20Q8 4 9 14Q8 23 12 18'],
    i: [6, 'M2 11Q1 24 7 17M2 6V6.4'],
    l: [7, 'M2 15C12 0 0 -5 2 16Q3 23 8 17'],
    m: [16, 'M2 11L2 20Q7 2 8 19Q14 2 14 16Q14 22 17 18'],
    n: [11, 'M2 11L2 20C5 10 9 7 9 15Q9 23 12 18'],
    o: [11, 'M7 11C1 8 -1 21 5 20C10 20 11 9 6 11Q5 15 12 13'],
    p: [11, 'M2 11L2 26M2 17C8 2 15 17 6 20L3 19'],
    r: [9, 'M2 11L2 20Q4 9 8 11'],
    s: [10, 'M8 12C5 7 -1 13 5 15C14 19 2 22 1 18'],
    t: [8, 'M4 6Q0 28 9 17M0 11L8 10'],
    u: [11, 'M2 11Q0 29 9 11Q8 23 12 18'],
    v: [10, 'M1 11Q5 29 8 11Q8 15 11 13'],
    y: [11, 'M2 11Q0 28 9 11C10 29 1 29 1 25Q2 22 9 19'],
};

function monthHeading(name) {
    let x = 6;
    const paths = [...name].map(letter => {
        const [advance, d] = brush[letter];
        const path = `<path transform="translate(${x} 0)" d="${d}"/>`;
        x += advance;
        return path;
    });
    return svg(`${x + 3} 30`, `<g transform="translate(0 1) skewX(-10)">${paths.join('')}</g>`, 2.45);
}

// The calendar is laid out by local dates, including months that span six rows.
export function gardenCalendar(now) {
    const year = now.getFullYear();
    const month = now.getMonth();
    const today = now.getDate();
    const start = new Date(year, month, 1).getDay();
    const count = new Date(year, month + 1, 0).getDate();
    const day = String(today).padStart(2, '0');
    const numerals = [...day].map((n, i) =>
        `<path transform="translate(${i * 36 + 4} 3)" d="${digits[n]}"/>`).join('');
    return `<div class="pp-garden-date">
            ${svg('70 50', numerals, 7.5)}
            <span>${year}/${String(month + 1).padStart(2, '0')}　周${'日一二三四五六'[now.getDay()]}</span>
        </div>
        <div class="pp-garden-month">
            ${monthHeading(now.toLocaleString('en-US', { month: 'long' }))}
            <div class="pp-days">
                ${[...'SMTWTFS'].map(d => `<span>${d}</span>`).join('')}
                ${Array.from({ length: count }, (_, i) => `<span${i === 0 ? ` style="grid-column:${start + 1}"` : ''}${i + 1 === today ? ' aria-current="date"' : ''}>${i + 1}</span>`).join('')}
            </div>
        </div>`;
}

function drawGardenClock(root, now, value) {
    const status = root.querySelector('.pp-garden-status');
    status.textContent = value;
    status.dateTime = value;
    const clock = root.querySelector('.pp-garden-clock');
    const minutes = now.getMinutes();
    const rotate = (hand, degrees) => clock.querySelector(hand).setAttribute('transform', `rotate(${degrees} 90 90)`);
    rotate('.pp-hour', now.getHours() % 12 * 30 + minutes / 2);
    rotate('.pp-minute', minutes * 6);
    const ticking = clock.querySelector('.pp-second').getAnimations()[0];
    if (ticking) ticking.currentTime = now.getSeconds() * 1000 + now.getMilliseconds();
    const calendar = root.querySelector('.pp-garden-calendar');
    if (calendar.dataset.date !== now.toDateString()) {
        calendar.dataset.date = now.toDateString();
        calendar.setAttribute('aria-label', now.toLocaleDateString('zh-CN', { dateStyle: 'full' }));
        calendar.innerHTML = gardenCalendar(now);
    }
}

// LINE 晴空 uses plain outline icons for navigation and solid service icons on Home.
const lineIcons = {
    back: '<path d="m15.5 3.5-8.5 8.5 8.5 8.5"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
    menu: '<path d="M3 5h18M3 12h18M3 19h18"/>',
    search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
    home: '<path d="M3 9.7 12 2l9 7.7V20a1 1 0 0 1-1 1h-5.5v-7h-5v7H4a1 1 0 0 1-1-1Z"/>',
    roster: '<path d="M12 3C6.2 3 2 6.7 2 11.4c0 3.8 2.9 7.3 8.2 8l.1 2.5C16.7 19 22 15.7 22 11.2 22 6.6 17.6 3 12 3Z"/><path d="M8 11.4h.1m3.9 0h.1m3.9 0h.1" stroke-width="2.3"/>',
    preset: '<rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M8 8h8m-8 4h8m-8 4h4"/>',
    theme: '<path d="M8 3a4.1 4.1 0 0 0 8 0l6 3.6-2.2 4.3-2.1-1V21H6.3V10L4 11 2 6.6Z"/>',
    more: '<rect x="2.5" y="2.5" width="7.5" height="7.5" rx="2"/><rect x="14" y="2.5" width="7.5" height="7.5" rx="2"/><rect x="2.5" y="14" width="7.5" height="7.5" rx="2"/><path d="M14 18h7.5m-3.75-3.75v7.5"/>',
    smile: '<circle cx="12" cy="12" r="9.5"/><path d="M8.6 9h.1m6.6 0h.1M7 13s1 4 5 4 5-4 5-4"/>',
    photo: '<rect x="2" y="3" width="20" height="18" rx="2.5"/><circle cx="8" cy="9" r="1.6"/><path d="m2 18 5-4 3 2 6-6 6 6"/>',
    send: '<path stroke="none" fill="currentColor" d="M2.1 3.1Q1.7 1.5 3.4 2.2l19.1 9q1.1.8 0 1.6l-19.1 9q-1.7.7-1.3-.9L4 13.7 15 12 4 10.3Z"/>',
    contact: '<circle fill="#12bd68" cx="12" cy="7" r="5.1"/><path fill="#12bd68" d="M2.4 21c0-10.5 19.2-10.5 19.2 0Q12 23 2.4 21Z"/>',
    stickers: '<circle fill="#ffce3a" cx="12" cy="12" r="10.6"/><path d="M8.3 9h.1m7.2 0h.1M7 13q5 7.5 10 0" stroke="#493c2d" stroke-width="1.9"/>',
    'character-voice': '<path stroke="#a17bf8" stroke-width="3" d="M3 10v4m4.5-8v12M12 2.5v19M16.5 8v8m4.5-6v4"/>',
    memory: '<rect x="3" y="2" width="18" height="20" rx="3.5" fill="#528efe"/><path stroke="white" stroke-width="1.6" d="M6.5 18.5H18"/><path fill="white" d="M12 2v10l2.6-2 2.6 2V2Z"/>',
    api: '<path fill="#ff7959" d="M13 1 3 13q-.7 1.2.7 1.2h6.9l-1.9 8.2q-.1 1.2 1.2.4L21 9.5q.7-1.1-.7-1.1H13L15.1 2Q15.4-.5 13 1Z"/>',
};

export function lineIcon(id) {
    return svg('24 24', lineIcons[id], 1.7);
}

export function chatDrawer(walletIcon) {
    const tools = [
        ['call', '电话', svg('24 24', '<path fill="currentColor" stroke="none" d="M7 2c1 0 1.3.5 1.6 1.4l1.2 3.8c.3 1-.3 1.6-1 2.2l-1.1 1c1.3 2.6 3.3 4.6 5.9 5.9l1.1-1.2c.6-.7 1.2-1.2 2.2-.9l3.8 1.2c.9.3 1.3.8 1.3 1.6v2.6c0 1.4-1.1 2.5-2.6 2.4C10.2 21.4 2.6 13.8 2 4.6 1.9 3.1 3 2 4.4 2Z"/>', 1.8)],
        ['people', '偷看 / 私聊', svg('24 24', '<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3.5"/>', 1.8)],
        ['transfer', '转账', walletIcon('transfer')],
        ['packet', '发红包', walletIcon('packet')],
        ['packs', '表情包设置', svg('24 24', '<path d="M20.8 13.5V8a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v8a5 5 0 0 0 5 5h5.5q1.4 0 2.4-1l4-4q1-1 1-2.5ZM14 21v-3a4 4 0 0 1 4-4h2.8M8.5 9v1m7-1v1m-7 3q2 2.7 5 1.2"/>', 1.7)],
        ['new-chat', '窗口管理', svg('24 24', '<rect x="6.5" y="3" width="15" height="13" rx="3"/><path d="M3 8v10a3 3 0 0 0 3 3h11M10.5 8h7m-7 3.5h4"/>', 1.8)],
        ['memory', '记忆管理', svg('24 24', '<path d="M12 6Q7.5 3 2 5v14q5.5-2 10 1 4.5-3 10-1V5q-5.5-2-10 1Zm0 0v14M16 4.5V12l1.8-1.5 1.7 1.5V4.5"/>', 1.7)],
        ['preset', '预设', penIcon('preset')],
        ['offline', '到线下互动', svg('24 24', '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.6"/>', 1.8)],
        ['voice-id', '音色 ID', svg('24 24', '<path d="M2.5 10v4m4.8-9v14M12 2v20m4.7-15v10m4.8-7v4"/>', 2.2)],
        ['wallet', '我的钱包', walletIcon('wallet')],
        ['toggle-multilang', '多语言', svg('24 24', '<path d="M2 6h13M8 3v3m4.5 0q-1 8-10 12M5 9q2 4.5 6 6m1 6 5-12 5 12m-8.4-4h6.8"/>', 1.8)],
        ['chat-bg', '聊天背景', lineIcon('photo')],
        ['more', '更多设置', penIcon('settings')],
    ];
    // The group picker and the one-to-one call share one spot.
    const pages = [tools.slice(0, 9), tools.slice(9)];
    return `<section id="pp-chat-drawer" aria-label="聊天快捷功能" hidden>
        <button type="button" class="pp-drawer-grip" data-quick="close" aria-label="收起快捷功能"></button>
        <div class="pp-drawer-pages">
            ${pages.map(page => `<div class="pp-drawer-grid">${page.map(([action, label, art]) =>
                `<button type="button" ${['offline','people'].includes(action) ? 'hidden ' : ''}${['more', 'new-chat', 'memory', 'preset'].includes(action) ? '' : 'aria-haspopup="dialog" '}data-quick="${action}"><span>${art}</span>${label}</button>`).join('')}</div>`).join('')}
        </div>
        <div class="pp-drawer-dots">${pages.map((_, i) => `<button type="button" data-drawer-page="${i}" aria-label="快捷功能第 ${i + 1} 页" aria-current="${i === 0}"></button>`).join('')}</div>
    </section>`;
}

// Draw at toolbar size so the eyes and smile stay legible at 24 px.
const expressionFaces = {
    ink: `<path d="M13 2.6C6 2 2 6.6 2.5 12.5S7 22 13 21.4S22.4 16 21.3 10S16.4 2.4 10 2.8"/>
        <path d="M8.2 9.6v1.2m8-1.8-2.6 1.7 2.6.6M8 14q4.2 5.6 8.3-.3"/>
        <path stroke-width="1" d="M4.2 8q1-2.5 3.6-3.4M19.5 15q-.7 2-2.4 3.2M20 5l1.6-1.8M21.5 7l1.7-.5"/>`,
    mint: `<path fill="var(--pp-swatch)" d="M11.7 6.9Q11.9.7 19 1.5q-.5 6.4-7.3 5.4Z"/>
        <path d="M12 6.8Q11 2.6 7.3 2.5"/><ellipse cx="12" cy="14.1" rx="9.1" ry="7.8"/>
        <path d="M8.2 12.4v1m7.6-1v1M9 16q3 3.4 6 0"/>`,
    'bunny-post': `<path fill="#fffaf0" d="M7 9C1.6-.4 10-2.7 11 8h2C14-2.7 22.4-.4 17 9c8.8 4.1 5.9 13-5 13S-1.8 13.1 7 9Z"/>
        <path d="M8.4 13.3v1m7.2-1v1M10 16q2 2.4 4 0"/>
        <path stroke="#e8968c" stroke-width="2" d="M6 16h.6m10.8 0h.6"/>`,
    'cherry-tea': `<path d="M7 12q5-3 5-10 5 3 6 8"/><path fill="#a5c189" d="M12 2Q5 1 3 6q7 1 9-4Z"/>
        <circle cx="17" cy="14.5" r="5" fill="#f5a08b"/><circle cx="8.5" cy="16.2" r="6.1" fill="#ffc2ad"/>
        <path d="M6.4 15.3v.3m4.2-.3v.3M7.4 18q1.1 1 2.2 0M18 12.2l.7.6"/>`,
    garden: `<path fill="#edc797" d="M4 10C-1 6.5 5.5.3 9 5.7a12 12 0 0 1 6 0C18.5.3 25 6.5 20 10c4.8 7-1 11-8 11S-.8 17 4 10Z"/>
        <ellipse cx="12" cy="15.5" rx="4.7" ry="3.4" stroke="none" fill="#fff3da"/>
        <path d="M8 11.5v.7m8-.7v.7M11.3 14.3h1.4l-.7.7zM10 16.2q2 2.3 4 0"/>`,
    mono: `<path fill="currentColor" stroke="none" d="M7 2h10q5 0 5 5v6h-4a5 5 0 0 0-5 5v4H7q-5 0-5-5V7q0-5 5-5Zm8 19v-3q0-3 3-3h3Z"/>
        <path stroke="#fff" stroke-width="1.8" d="M7.5 8v1m8-1v1M7 12q1 2.7 4.2 2.7"/>`,
};

export function expressionIcon(themeId) {
    const face = expressionFaces[themeId];
    return face ? svg('24 24', face, themeId === 'ink' ? 1.65 : 1.5) : lineIcon('smile');
}

function lineHome() {
    const services = [['contact', '角色'], ['stickers', '表情包'], ['character-voice', '音色'], ['memory', '记忆'], ['api', 'API']];
    return `<div class="pp-line-home">
        <div class="pp-line-tools">
            <label class="pp-line-search">${lineIcon('search')}
                <input type="search" placeholder="搜索最近对话" aria-label="搜索最近对话" autocomplete="off" />
            </label>
            <button type="button" class="pp-line-park" data-tab="sms">
                <strong></strong><span></span>
            </button>
            <nav class="pp-line-services" aria-label="常用服务">
                ${services.map(([tab, text]) => `<button type="button" data-tab="${tab}">${lineIcon(tab)}${text}</button>`).join('')}
            </nav>
        </div>
        <div class="pp-line-list">
            <button type="button" class="pp-line-heading" data-tab="roster">
                最近对话 <small></small>${lineIcon('next')}
            </button>
            <div class="pp-line-recents"></div>
        </div>
    </div>`;
}

function lineDock() {
    const tabs = [['home', '主页'], ['roster', '聊天'], ['preset', '预设'], ['theme', '主题'], ['more', '更多']];
    return `<nav class="pp-line-dock" aria-label="小手机导航">
        ${tabs.map(([tab, text]) => `<button type="button" data-tab="${tab}">${lineIcon(tab)}${text}</button>`).join('')}
    </nav>`;
}

function iosHome() {
    const compose = svg('24 24', '<path d="M11 4H5.5A2.5 2.5 0 0 0 3 6.5v12A2.5 2.5 0 0 0 5.5 21h12a2.5 2.5 0 0 0 2.5-2.5V13M9 15l1-4L19 2a2.12 2.12 0 0 1 3 3l-9 9-4 1ZM17.5 3.5l3 3"/>', 1.85);
    const tools = [
        ['stickers', '表情包', '<path d="M20.8 14.6A9.4 9.4 0 1 0 14.6 21Q19.6 20 20.8 14.6ZM14 21v-4a3 3 0 0 1 3-3h4M8.5 9v1m6-1v1M7.8 14q1.1 2 3.4 2"/>'],
        ['preset', '预设', '<path d="M3 6h9m5 0h4M3 12h4m5 0h9M3 18h9m5 0h4"/><circle cx="14.5" cy="6" r="2.3"/><circle cx="9.5" cy="12" r="2.3"/><circle cx="14.5" cy="18" r="2.3"/>'],
        ['theme', '主题', '<path d="M12 2.5a9.5 9.5 0 1 0 0 19q3 0 2-3.3c-.7-2.5.7-3.5 3-3.5 3.1 0 4.5-1 4.5-4C21.5 6.5 17 2.5 12 2.5Z"/><path d="M6.3 13h.1m2-5h.1m5-1h.1m3.7 3h.1" stroke-width="3"/>'],
        ['api', 'API', '<path d="m7 8-4.5 4L7 16m10-8 4.5 4-4.5 4M14 5l-4 14"/>'],
        ['more', '更多', '<circle cx="12" cy="12" r="9.5"/><path d="M7.6 12h.1m4.2 0h.1m4.2 0h.1" stroke-width="3"/>'],
    ];
    return `<div class="pp-ios-home">
        <div class="pp-ios-heading">
            <h2>信息</h2>
            <button type="button" data-tab="sms" aria-label="打开当前对话" title="打开当前对话">${compose}</button>
        </div>
        <label class="pp-ios-search">${lineIcon('search')}
            <input type="search" placeholder="搜索" aria-label="搜索联系人和最近信息" autocomplete="off">
        </label>
        <div class="pp-ios-recents"></div>
    </div>
    <nav class="pp-ios-tools" aria-label="常用功能">
        ${tools.map(([tab, text, path]) => `<button type="button" data-tab="${tab}">${svg('24 24', path, 1.8)}${text}</button>`).join('')}
    </nav>`;
}

function iosModeButton() {
    const moon = svg('24 24', '<path d="M20.8 14.3A9.35 9.35 0 0 1 9.7 3.2a9.4 9.4 0 1 0 11.1 11.1Z" fill="currentColor"/>', 1.2);
    const sun = svg('24 24', '<circle cx="12" cy="12" r="4.6" fill="currentColor"/><path d="M12 1v2.6M12 20.4V23M1 12h2.6M20.4 12H23M4.2 4.2l1.9 1.9m11.8 11.8 1.9 1.9M4.2 19.8l1.9-1.9M17.9 6.1l1.9-1.9"/>', 1.8);
    return `<button type="button" hidden class="pp-toolbar-btn pp-ios-mode" aria-label="夜间模式" aria-pressed="false">${moon}${sun}</button>`;
}

function monoHome() {
    // Each recessed symbol is a shortcut. The two rockers are independent buttons.
    const shapes = {
        sms: 'M16 3C7.8 3 2 8.4 2 15c0 3.7 1.9 7 5 9.2L5 30l7.6-3.4Q14.3 27 16 27c8.3 0 14-5.4 14-12S24.3 3 16 3ZM8 15a1.8 1.8 0 1 1 3.6 0A1.8 1.8 0 1 1 8 15Zm6.2 0a1.8 1.8 0 1 1 3.6 0 1.8 1.8 0 1 1-3.6 0Zm6.2 0a1.8 1.8 0 1 1 3.6 0 1.8 1.8 0 1 1-3.6 0Z',
        roster: 'M15.7 3a13 13 0 1 1-11.4 19.5l3.5-2A9 9 0 1 0 8 11h4l-8 7-3-10 3.2 1.4A13 13 0 0 1 15.7 3Zm-1.3 6h3v6.3l4.8 3.2-1.6 2.4-6.2-4Z',
        contact: 'M16 2.4a6.8 6.8 0 1 1 0 13.6 6.8 6.8 0 1 1 0-13.6ZM3.5 26.4C4.8 15.3 27.2 15.3 28.5 26.4Q29 29 26 29H6q-3 0-2.5-2.6Z',
        preset: 'M3 7h10a5 5 0 0 1 9.4 0H29v3h-6.6a5 5 0 0 1-9.4 0H3ZM3 22h5a5 5 0 0 1 9.4 0H29v3H17.4A5 5 0 0 1 8 25H3Z',
        theme: 'M16 29C12.3 26 2.4 19.3 2.4 11.7 2.4 3.1 12 1 16 7.2 20 1 29.6 3.1 29.6 11.7 29.6 19.3 19.7 26 16 29Z',
        stickers: 'M16 2a14 14 0 1 0 0 28 14 14 0 1 0 0-28ZM9 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm10 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0ZM8 18h2.8c1.7 5.2 8.7 5.2 10.4 0H24c-2 9-14 9-16 0Z',
        memory: 'M7 2.5h18a3 3 0 0 1 3 3V29H8a4 4 0 0 1-4-4V5.5a3 3 0 0 1 3-3ZM8.5 23a1.7 1.7 0 0 0 0 3.4H25V23ZM15 5v10l3.5-2.8L22 15V5Z',
        more: 'M16 2a14 14 0 1 0 0 28 14 14 0 1 0 0-28ZM7 16a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm7 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm7 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
    };
    const icon = id => svg('32 32', `<path fill="currentColor" fill-rule="evenodd" d="${shapes[id]}"/>`, 0);
    const key = (tab, title) => `<button type="button" class="pp-mono-key" data-tab="${tab}" aria-label="${title}" title="${title}">${icon(tab)}</button>`;
    const wave = svg('32 32', '<path d="M3 13v6M7.3 9v14M11.7 4v24M16 11v10M20.3 6v20M24.7 10v12M29 13v6"/>', 2.8);
    return `<nav class="pp-mono-home" aria-label="小手机应用">
        <time class="pp-mono-clock"></time>
        ${key('sms', '短信')}${key('roster', '最近对话')}
        ${key('contact', '角色设置')}${key('preset', '预设')}
        <div class="pp-mono-switch">
            <button type="button" data-tab="theme" aria-label="主题"><span>${icon('theme')}</span><span>主题<small></small></span></button>
            <button type="button" data-cycle="1" aria-label="下一种配色">+</button>
            <button type="button" data-cycle="-1" aria-label="上一种配色">−</button>
        </div>
        <button type="button" class="pp-mono-api" data-tab="api" aria-label="API 设置">
            <span><b>API</b><small></small></span>
            ${svg('24 24','<path fill="currentColor" d="M14 1 4.5 14H11L9 23 20 10h-7l2.5-9Z"/>',0)}
        </button>
        ${key('stickers', '表情包')}
        <div class="pp-mono-scale">
            <button type="button" data-size-step="1" aria-label="增大字号">+</button>
            <span aria-hidden="true">Aa</span>
            <button type="button" data-size-step="-1" aria-label="减小字号">−</button>
            <output aria-label="当前字号"></output><small>字号</small>
        </div>
        <button type="button" class="pp-mono-sound" data-tab="character-voice">
            ${wave}<span>音色<small></small></span>
        </button>
        ${key('memory', '记忆管理')}
        <button type="button" class="pp-mono-more" data-tab="more">${icon('more')}<span>更多设置</span></button>
    </nav>`;
}

export function phoneNavigation() {
    const buttons = Object.entries(apps).map(([key, [name, drawing]]) => `
        <button type="button" class="pp-app" data-tab="${key}">
            ${svg('88 88', appFrame + drawing, 2.35)}
            <span class="pp-stamp" aria-hidden="true">
                ${svg('96 96', '<use href="#pp-post-frame"/><use href="#pp-tea-frame"/>', 1.75)}
            </span>
            <span>${name}</span>
        </button>`).join('');
    return `
        <svg aria-hidden="true" focusable="false" width="0" height="0" style="position:absolute">
            <defs>
                ${stationeryFrames()}
                <filter id="pp-tint-stroke" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
                    <feFlood style="flood-color:var(--pp-edge, #1d1e21)" result="pigment"/>
                    <feComposite in="pigment" in2="SourceAlpha" operator="in"/>
                </filter>
                <filter id="pp-pencil-stroke" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">
                    <feTurbulence type="fractalNoise" baseFrequency=".19 .22" numOctaves="3" seed="7" result="paper"/>
                    <feDisplacementMap in="SourceGraphic" in2="paper" scale="2.05" xChannelSelector="R" yChannelSelector="G" result="line"/>
                    <feOffset in="line" dx=".65" dy=".6"/>
                    <feComponentTransfer><feFuncA type="linear" slope=".19"/></feComponentTransfer>
                    <feMerge><feMergeNode/><feMergeNode in="line"/></feMerge>
                </filter>
            </defs>
        </svg>
        <header class="pocket-phone-topbar">
            <time class="pp-garden-status"></time>
            <button type="button" class="pp-toolbar-btn" data-tab="home" title="返回桌面" aria-label="返回桌面">${penIcon('home')}<span class="pp-line-back">${lineIcon('back')}</span></button>
            <div class="pp-line-profile">
                <span></span><div><strong></strong><time></time></div>
            </div>
            <button type="button" class="pp-home-more" data-tab="more" title="更多设置">${penIcon('settings')}<span>更多</span></button>
            <button type="button" class="pocket-phone-top-meta" id="pp-contact-open" disabled>
                <img class="pocket-phone-avatar" id="pocket-phone-avatar" alt="" />
                <span class="name" id="pocket-phone-title">小手机</span>
                <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
            </button>
            <button type="button" class="pp-toolbar-btn pp-line-chats" data-tab="roster" title="最近对话" aria-label="最近对话">${lineIcon('roster')}</button>
            <button type="button" class="pp-toolbar-btn pp-line-menu" data-tab="more" title="更多" aria-label="更多">${lineIcon('menu')}</button>
            <button type="button" hidden class="pp-toolbar-btn" data-action="close" title="退出小手机，回到酒馆" aria-label="退出小手机">${penIcon('exit')}</button>
            <button type="button" hidden class="pp-toolbar-btn" data-tab="sms" title="返回对话" aria-label="返回对话">${penIcon('back')}</button>
            <button type="button" class="pp-ios-edit" data-tab="roster" aria-label="编辑最近对话">编辑</button>
            ${iosModeButton()}
        </header>
        <div class="pocket-phone-view pp-home" data-view="home">
            <div class="pp-desktop">
                <div class="pp-garden-calendar" role="img"></div>
                <div class="pp-postcard">
                    <svg class="pp-frame" aria-hidden="true" viewBox="0 0 360 168" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                        <path class="pp-stamp-rim" d="${stampPath(22, 10, 16, 8)}"/>
                        <rect class="pp-stamp-center" x="16" y="16" width="328" height="136" rx="3"/>
                        <rect class="pp-print" x="17" y="17" width="326" height="134" stroke="none"/>
                    </svg>
                    <time class="pp-clock"></time>
                </div>
                <nav class="pp-app-grid" aria-label="小手机应用">${buttons}${gardenWidgets()}</nav>
                ${gardenPalette()}
            </div>
            ${monoHome()}
            ${lineHome()}
            ${iosHome()}
        </div>
        ${lineDock()}
        ${themePage()}`;
}

// Digits follow the same slightly uneven pen line on every platform.
const digits = [
    'M13 3C-1 3 -2 40 12 40C26 41 27 3 13 3Z',
    'M5 11L14 3Q13 19 14 39M5 39Q13 39 22 39',
    'M3 10C8 0 22 1 21 12Q21 20 3 39Q14 38 23 39',
    'M3 8Q10 1 18 5C25 10 19 19 10 20C28 19 25 39 12 40Q6 40 2 35',
    'M15 3Q8 14 2 26L24 25M18 13L18 40',
    'M21 4L6 4L4 20C24 9 29 39 12 40Q6 40 2 36',
    'M19 3C5 8 -5 39 12 40C28 41 25 14 10 20Q5 22 4 26',
    'M2 5Q13 4 23 4Q11 26 8 40',
    'M13 3C-1 4 3 18 13 21C27 25 25 40 12 40C-2 40 -1 26 12 21C24 16 24 3 13 3Z',
    'M21 16C21 0 3 -2 3 14C3 29 20 24 21 16Q20 32 7 40',
];

let clockTimer;
export function showHomeClock(root, visible) {
    clearTimeout(clockTimer);
    if (!visible || root.dataset.theme === 'ios') return;
    const time = root.querySelector('.pp-clock');
    const draw = () => {
        if (!time.isConnected) return;
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const value = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
        clockTimer = setTimeout(draw, 60000 - now.getSeconds() * 1000 - now.getMilliseconds());
        if (root.dataset.theme === 'garden') return drawGardenClock(root, now, value);
        const date = `${pad(now.getMonth() + 1)} / ${pad(now.getDate())}　星期${'日一二三四五六'[now.getDay()]}`;
        if (root.dataset.theme === 'line') {
            const clock = root.querySelector('.pp-line-profile time');
            clock.dateTime = value;
            clock.textContent = `${now.getMonth() + 1}月${now.getDate()}日 周${'日一二三四五六'[now.getDay()]}　${value}`;
            return;
        }
        if (root.dataset.theme === 'mono') {
            const clock = root.querySelector('.pp-mono-clock');
            clock.dateTime = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${value}`;
            clock.setAttribute('aria-label', value + ' ' + date);
            const day = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
            const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
            clock.innerHTML = `<span><b>${pad(now.getHours())}</b><i></i><b>${pad(now.getMinutes())}</b></span>
                <span>${day}</span><span>${weekday}</span>`;
            return;
        }
        const strokes = [...value].map((n, i) => n === ':'
            ? '<path d="M80 14v1M80 29v1" stroke-width="5"/>'
            : `<path transform="translate(${[1,36,0,100,135][i]} 0)" d="${digits[n]}"/>`).join('');
        // Like the face value on a stamp, the pastel numerals have a dark outline.
        const clock = root.classList.contains('pp-bunny')
            ? svg('168 52', `<g transform="translate(4 4)">
                <g stroke-width="7.7">${strokes}</g>
                <g class="pp-numerals" stroke-width="4.6">${strokes}</g>
            </g>`, 3.25)
            : svg('160 44', strokes, 3.25);
        time.setAttribute('aria-label', value + ' ' + date);
        time.innerHTML = clock + `<span>${date}</span>`;
    };
    draw();
}

const themes = [
    { id: 'ink', name: '铅笔手绘', paper: true },
    { id: 'mint', name: '清新薄荷' },
    { id: 'bunny-post', name: '兔兔邮局', bunny: true, font: 'wenkai' },
    { id: 'cherry-tea', name: '樱桃茶会', bunny: true, font: 'zcoolkuaile' },
    { id: 'garden', name: '小熊花园', font: 'wenkai' },
    { id: 'mono', name: '月影磨砂', font: 'notosanssc' },
    { id: 'line', name: 'LINE 晴空', font: 'notosanssc' },
    { id: 'ios', name: 'iOS 短信', font: 'system' },
    ...bundledThemes,
];

const inks = [
    ['#333841', '石墨灰'], ['#6588b1', '雾蓝'], ['#638e77', '松绿'],
    ['#c48a4d', '琥珀'], ['#c37589', '玫瑰粉'], ['#967bb3', '丁香紫'],
];

// Original colours come first. Keep reading ink and garden's saved colour and fabric.
const swatches = {
    line: ['晴空绿', '#80e277', '#00823d'],
    silver: ['月光银', '#96989a', '#414141'],
    seafoam: ['海盐薄荷', '#94c7bb', '#355f58'],
    mint: ['清薄荷', '#7ddec0', '#127559'],
    meadow: ['鼠尾草绿', '#bacc97', '#586f40'],
    peach: ['蜜桃橙', '#f6b69c', '#a14b42'],
    pink: ['蔷薇粉', '#e4a7b6', '#8d495e'],
    butter: ['黄油杏', '#e6bf80', '#805829'],
    blue: ['雾霭蓝', '#9bbbd8', '#3b6083'],
    violet: ['香芋紫', '#bba8d6', '#655080'],
};
// Pastel fills pair with a deeper tint for small labels and icons.
const iosColors = {
    system: ['系统蓝（默认）', '#007aff', '#0072ed'],
    blue: ['苏打蓝', '#b6ddff', '#4076ab'],
    pink: ['奶桃粉', '#ffc4da', '#ad4d76'],
    violet: ['芋泥紫', '#d9c8ff', '#7855ae'],
    mint: ['薄荷绿', '#afe9d7', '#277664'],
    peach: ['奶杏橙', '#ffd2ad', '#a35a28'],
};

export function bubbleTextColor(hex) {
    const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
        const channel = parseInt(pair, 16) / 255;
        return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
    });
    return .2126 * r + .7152 * g + .0722 * b > .179 ? '#000' : '#fff';
}

// Keep the saved 'butter' key and the other themes' apricot swatch.
const lineButter = ['柠檬黄', '#ffdc3d', '#765805'];
function swatchFor(themeId, color, iosDark = false) {
    if (themeId === 'ios-retro') return retroColors[color];
    const imported = importedTheme(themeId)?.colors?.[color];
    if (imported) return imported;
    if (themeId === 'ios') {
        if (color === 'system' && iosDark) return [iosColors.system[0], '#0a84ff', '#409cff'];
        if (iosColors[color]) return iosColors[color];
        // Keep the picked fill exact. A light tint needs a darker link on white.
        const ink = bubbleTextColor(color) === '#000' ? `color-mix(in srgb, ${color} 45%, black)` : color;
        return [color.toUpperCase(), color, ink];
    }
    return themeId === 'line' && color === 'butter' ? lineButter : swatches[color];
}

const retroColors = {
    green: ['经典绿', '#abea39', '#476587'],
    pink: ['复古粉', '#f9daea', '#98446f'],
};
const palettes = {
    ios: Object.keys(iosColors),
    line: ['line', 'pink', 'butter', 'blue', 'violet'],
    mint: ['mint', 'pink', 'butter', 'blue', 'violet'],
    'bunny-post': ['meadow', 'pink', 'butter', 'blue', 'violet'],
    'cherry-tea': ['peach', 'pink', 'meadow', 'blue', 'violet'],
    mono: ['silver', 'seafoam', 'pink', 'blue', 'violet'],
};

for (const {id} of bundledThemes) {
    const colors = importedTheme(id).colors;
    if (colors) palettes[id] = Object.keys(colors);
}
const paletteSlots = Math.max(6, ...Object.values(palettes).map(colors => colors.length));

function selectedPalette(settings, id) {
    if (id === 'ios-retro') return themeAsset(id, settings) === 'pink-retro' ? 'pink' : 'green';
    const choices = palettes[id];
    const saved = settings.phoneAppearance?.[id]?.palette;
    if (id === 'ios' && typeof saved === 'string' && /^#[\da-f]{6}$/i.test(saved)) {
        const hex = saved.toLowerCase();
        return choices.find(key => iosColors[key][1] === hex) || hex;
    }
    return choices?.includes(saved) ? saved : choices?.[0];
}

const faces = [
    ['default', '跟随酒馆', '默认'], ['wenkai', '霞鹜文楷', '手写'],
    ['notosanslight', 'Noto 细黑', '极简'], ['notoseriflight', 'Noto 细宋', '清冷'],
    ['chillround', '寒蝉全圆体', '圆润'], ['maiyuan', '荆南麦圆体', '软糯'],
    ['notosanssc', 'Noto 黑体', '方正'], ['notoserifsc', 'Noto 宋体', '经典'],
    ['zcoolkuaile', '站酷快乐体', '可爱'],
    ['fusionpixel', '缝合像素体', '像素'],
    ['system', '系统字体', '原生'],
];

const fontSize = { min: 80, max: 140, step: 5, normal: 100 };

function themePage() {
    const tick = `<span class="pp-choice-mark">${penIcon('check')}</span>`;
    return `<section class="pocket-phone-view pocket-phone-panel pp-theme-page" data-view="theme" aria-label="主题设置">
        <div class="pp-theme-inner">
            <div class="pp-appearance-tabs" role="tablist" aria-label="外观设置">
                ${[['style','主题'],['color','配色'],['font','字体']].map(([key,title],i) =>
                    `<button type="button" role="tab" data-appearance-tab="${key}" id="pp-appearance-${key}"
                        aria-controls="pp-pane-${key}" aria-selected="${i===0}" tabindex="${i ? -1 : 0}">${title}</button>`).join('')}
            </div>
            <div class="pp-theme-pane" id="pp-pane-style" role="tabpanel" aria-labelledby="pp-appearance-style">
                <div class="pp-library-head">
                    <h3 id="pp-styles-label">主题风格</h3>
                    <span class="pp-library-hint"><span>长按</span><span>右键</span>可导出</span>
                    <button type="button" data-library="import" data-kind="theme">＋ 导入美化</button>
                    <input hidden type="file" accept=".json,.css" data-import="theme">
                </div>
                <div class="pp-library-status" role="status"></div>
                <div class="pp-styles" role="group" aria-labelledby="pp-styles-label">
                    ${themes.filter(t=>themeFamily(t.id) === t.id).reverse().map(({id, name, bunny}) => `
                        <button type="button" data-style="${id}">
                            <span class="pp-mini-screen${bunny ? ' pp-bunny-preview' : ''}" aria-hidden="true"><span>Hi!</span><span>你好呀</span></span>
                            <span class="pp-style-name">${id === 'ios-retro' ? `<span>${name}<small>经典绿 · 复古粉</small></span>` : name}${tick}</span>
                        </button>`).join('')}
                </div>
                <button type="button" class="pp-theme-reset">恢复当前主题默认设置</button>
            </div>
            <div class="pp-library-actions" role="group" id="pp-theme-actions" aria-label="主题操作" hidden>
                <button type="button" data-library="export" data-kind="theme">${svg('24 24','<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',1.8)}导出</button>
                <button type="button" data-library="rename" data-kind="theme" hidden>改名</button>
                <button type="button" data-library="delete" data-kind="theme" hidden>删除</button>
            </div>
            <div class="pp-theme-pane" id="pp-pane-color" role="tabpanel" aria-labelledby="pp-appearance-color" hidden>
                <h3 class="pp-color-preview-title"><span data-active-style></span></h3>
                <div class="pp-color-preview">
                    <div class="pp-example-char"><strong>对方</strong><span>今晚看电影吗？</span></div>
                    <div class="pp-example-user"><strong>我</strong><span>好，七点见！</span></div>
                </div>
                <div class="pp-garden-options" hidden>
                    <h3>格纹配色 <span id="pp-fabric-label"></span></h3>
                    ${gardenPalette()}
                </div>
                <div class="pp-color-options" hidden>
                    <h3 id="pp-swatch-heading">主题配色 <span id="pp-swatch-name"></span></h3>
                    <div class="pp-flowers" role="group" aria-labelledby="pp-swatch-heading">
                        ${Array.from({ length: paletteSlots }, () => `<button type="button" data-swatch>${colorFlower()}</button>`).join('')}
                        <label class="pp-custom-color pp-ios-picker" title="自定义主题色" hidden>${penIcon('picker')}
                            <input type="color" id="pp-ios-color" aria-label="自定义主题色">
                        </label>
                    </div>
                </div>
                <div class="pp-paper-options">
                    <h3 id="pp-palette-label">纸笔配色 <span id="pp-color-label"></span></h3>
                    <div class="pp-palette" role="group" aria-labelledby="pp-palette-label">
                        ${inks.map(([hex, name]) => `
                            <button type="button" data-tone="${hex}" title="${name}" aria-label="${name}" style="--swatch:${hex}">${colorFlower()}</button>`).join('')}
                        <label class="pp-custom-color" title="自定义颜色">${penIcon('picker')}
                            <input type="color" aria-label="自定义颜色" id="pp-custom-tone">
                        </label>
                    </div>
                </div>
                <button type="button" class="pp-color-detail">
                    <span>气泡颜色</span><i aria-hidden="true"></i><i aria-hidden="true"></i>${lineIcon('next')}
                </button>
            </div>
            <div class="pp-theme-pane" id="pp-pane-font" role="tabpanel" aria-labelledby="pp-appearance-font" hidden>
                <h3 class="pp-size-heading">
                    <span id="pp-size-label">字体大小</span>
                    <output id="pp-size-value" for="pp-font-size"></output>
                    <button type="button" id="pp-size-reset">还原字号</button>
                </h3>
                <div class="pp-size-card">
                    <div class="pp-size-control">
                        <button type="button" id="pp-size-down" aria-label="减小字号">A−</button>
                        <input id="pp-font-size" type="range" aria-labelledby="pp-size-label"
                            min="${fontSize.min}" max="${fontSize.max}" step="${fontSize.step}" value="${fontSize.normal}">
                        <button type="button" id="pp-size-up" aria-label="增大字号">A+</button>
                    </div>
                    <div class="pp-size-example">晚安，明天见。Aa 123</div>
                </div>
                <h3 id="pp-fonts-label">字体<span data-active-style></span></h3>
                <div id="pp-fonts" role="group" aria-labelledby="pp-fonts-label">
                    ${faces.map(([id, name, type]) => `
                        <button type="button" data-face="${id}" aria-label="${name}，${type}">
                            <span class="pp-face-name">${name}<small>${type}</small></span>
                            <span class="pp-sample" aria-hidden="true">晚安，好梦 Aa</span>${tick}
                        </button>`).join('')}
                </div>
            </div>
        </div>
    </section>`;
}

// Do not offer the switch on a day-only replacement of an iOS pack.
function supportsNight(id, settings) {
    if (id === 'ios') return true;
    const pack = importedTheme(themeAsset(id, settings));
    return pack?.base === 'ios' && pack.css.includes('[data-ios-dark]');
}

export function themeValues(settings) {
    const theme = themes.find(t => t.id === themeFamily(settings.phoneTheme)) || themes[0];
    const options = settings.phoneAppearance?.[settings.phoneTheme] ?? settings.phoneAppearance?.[theme.id];
    const face = faces.find(([id]) => id === options?.font)?.[0] || theme.font || 'default';
    const tone = theme.paper && /^#[\da-f]{6}$/i.test(options?.color) ? options.color.toLowerCase() : inks[0][0];
    const fabric = gardenColors.find(([id]) => id === settings.phoneAppearance?.garden?.fabric) || gardenColors[0];
    const percent = options?.fontScale;
    const fontScale = Number.isFinite(percent)
        ? Math.min(fontSize.max, Math.max(fontSize.min, Math.round(percent / fontSize.step) * fontSize.step))
        : fontSize.normal;
    const dark = options?.dark === true && supportsNight(theme.id, settings);
    return { theme, face, tone, fabric, fontScale, dark, palette: selectedPalette(settings, theme.id) };
}

// The settings sample and the chat shortcut share the same artwork. Keep it
// independent of the phone's SVG definitions, which are hidden in main chat.
export function floatingBubble(settings) {
    const { theme, tone, fabric, palette } = themeValues(settings);
    const asset = importedTheme(themeAsset(theme.id,settings));
    const key = [theme.id, tone, fabric[0], palette, asset?.version || '', asset?.preview[3] || ''].join(':');
    const tint = palette && theme.id !== 'ios-retro' && palette !== palettes[theme.id]?.[0] ? `;--pp-orb:${swatchFor(theme.id, palette)[2]}` : asset ? ';--pp-orb:'+asset.preview[3] : '';
    const handset = svg('24 24', `
        <rect x="5.6" y="1.7" width="12.8" height="20.6" rx="3.1"/>
        <path d="M10.4 4.7h3.2" stroke-width="1.7"/>`, 2);
    const html = `<span class="pp-float-art" aria-hidden="true" data-theme="${theme.id}"
        data-garden-color="${fabric[0]}" style="--pp-pen:${tone}${tint}">${handset}</span>`;
    if (asset?.orb) return { key,html:`<img class="pp-library-orb" src="${asset.orb}" alt="">` };
    return { key, html };
}

// Save fractions of the full travel area, so the bubble stays on screen after rotation.
export function bindBubbleDrag(button) {
    const storageKey = 'st-pocket-phone:bubble-position';
    let drag = null;
    let moved = false;
    function place(x, y) {
        button.style.setProperty('--pp-fab-x', String(x));
        button.style.setProperty('--pp-fab-y', String(y));
        button.classList.add('pp-positioned');
    }
    try {
        const pos = JSON.parse(localStorage.getItem(storageKey));
        if (pos && [pos.x, pos.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) place(pos.x, pos.y);
    } catch { /* Storage can be disabled. */ }
    button.addEventListener('pointerdown', e => {
        if (e.button !== 0 || !e.isPrimary || drag) return;
        const rect = button.getBoundingClientRect();
        moved = false;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, rect };
        button.setPointerCapture(e.pointerId);
    });
    const move = e => {
        if (drag?.id !== e.pointerId) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        const { left, top, width, height } = drag.rect;
        const ratio = (px, span) => Math.min(1, Math.max(0, px / Math.max(1, span)));
        const x = ratio(left + dx, document.documentElement.clientWidth - width);
        const y = ratio(top + dy, document.documentElement.clientHeight - height);
        drag.position = { x, y };
        button.classList.add('pp-dragging');
        place(x, y);
    };
    button.addEventListener('pointermove', move);
    const finish = e => {
        if (drag?.id !== e.pointerId) return;
        // A fast flick may end between move events. Keep the release point.
        if (e.type === 'pointerup' && Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) move(e);
        if (drag.position && e.type === 'pointerup') {
            try { localStorage.setItem(storageKey, JSON.stringify(drag.position)); } catch { /* session only */ }
        }
        drag = null;
        button.classList.remove('pp-dragging');
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, finish);
    button.addEventListener('click', e => {
        if (moved && (e.detail || e.pointerType)) e.stopImmediatePropagation();
    }, true);
}

function paintFontSize(root, percent) {
    const slider = root.querySelector('#pp-font-size');
    const label = `${percent}%`;
    root.style.setProperty('--pp-font-scale', String(percent / fontSize.normal));
    if (slider.valueAsNumber !== percent) slider.value = String(percent);
    slider.setAttribute('aria-valuetext', label);
    root.querySelector('#pp-size-value').value = label;
    root.querySelector('#pp-size-down').disabled = percent <= fontSize.min;
    root.querySelector('#pp-size-up').disabled = percent >= fontSize.max;
    root.querySelector('#pp-size-reset').disabled = percent === fontSize.normal;
    root.querySelector('.pp-mono-scale output').value = label;
    root.querySelector('[data-size-step="-1"]').disabled = percent <= fontSize.min;
    root.querySelector('[data-size-step="1"]').disabled = percent >= fontSize.max;
}

function paintPalette(root, page, settings, theme) {
    const iosDark = settings.phoneAppearance?.ios?.dark === true;
    // Previews remember the colours of their own theme, even when inactive.
    function tint(el, id) {
        const color = selectedPalette(settings, id);
        if (id === 'ios' && color.startsWith('#')) el.style.setProperty('--ios-on-out', bubbleTextColor(color));
        else el.style.removeProperty('--ios-on-out');
        if (color && id !== 'ios-retro' && color !== palettes[id]?.[0]) el.dataset.recolored = color;
        else delete el.dataset.recolored;
        if (color) {
            const [, fill, ink] = swatchFor(id, color, iosDark);
            el.style.setProperty('--pp-swatch', fill);
            el.style.setProperty('--pp-depth', ink);
        } else {
            el.style.removeProperty('--pp-swatch');
            el.style.removeProperty('--pp-depth');
        }
    }
    tint(root, theme.id);
    for (const tile of page.querySelectorAll('[data-style]')) {
        const id = tile.dataset.style;
        tint(tile, id);
        tile.toggleAttribute('data-ios-dark', settings.phoneAppearance?.[id]?.dark === true && supportsNight(id, settings));
    }
    const choices = theme.id === 'ios-retro' ? Object.keys(retroColors) : palettes[theme.id];
    const ios = theme.id === 'ios';
    const picker = page.querySelector('#pp-ios-color');
    picker.parentElement.hidden = !ios;
    page.querySelector('.pp-color-options').hidden = !choices;
    if (!choices) return;
    const selected = selectedPalette(settings, theme.id);
    const [selectedName, fill] = swatchFor(theme.id, selected, iosDark);
    if (ios) {
        if (picker.value !== fill) picker.value = fill;
        picker.parentElement.classList.toggle('is-custom', selected.startsWith('#'));
    }
    page.querySelector('#pp-swatch-name').textContent = selectedName;
    page.querySelectorAll('[data-swatch]').forEach((button, i) => {
        const id = choices[i];
        button.hidden = !id;
        if (!id) {
            button.dataset.swatch = '';
            button.removeAttribute('aria-pressed');
            return;
        }
        const [name, fill, ink] = swatchFor(theme.id, id, iosDark);
        button.dataset.swatch = id;
        button.style.setProperty('--swatch', fill);
        button.style.setProperty('--check', ios && id === 'system' ? 'white' : ink);
        button.title = name;
        button.setAttribute('aria-label', name);
        button.setAttribute('aria-pressed', String(id === selected));
    });
    if (theme.id === 'mono') root.querySelector('.pp-mono-switch small').textContent = selectedName;
}

function paintTheme(root, settings) {
    const { theme, face, tone, fabric, fontScale, dark } = themeValues(settings);
    root.dataset.theme = theme.layout ?? theme.id;
    const asset = themeAsset(theme.id,settings);
    const pack = importedTheme(asset);
    root.dataset.themeKey = theme.id;
    applyImported(root,asset);
    root.dataset.skinMessages = pack?.messages || '';
    root.dataset.skinTitle = pack?.title || '';
    root.toggleAttribute('data-recent-home', !!pack);
    const classicHeader = pack?.header === 'compact';
    const recent = root.querySelector('.pp-ios-edit');
    recent.textContent = classicHeader ? '最近聊天' : '编辑';
    recent.setAttribute('aria-label', classicHeader ? '最近聊天' : '编辑最近对话');
    root.toggleAttribute('data-compact-home',classicHeader);
    root.toggleAttribute('data-ios-dark', dark);
    const mode = root.querySelector('.pp-ios-mode');
    mode.hidden = !supportsNight(theme.id, settings);
    mode.setAttribute('aria-pressed', String(dark));
    mode.title = dark ? '切换到日间模式' : '切换到夜间模式';
    root.querySelector('.pp-expression-toggle').innerHTML = expressionIcon(theme.id);
    root.dataset.font = face;
    const garden = theme.id === 'garden';
    root.classList.toggle('pp-bunny', !!theme.bunny);
    root.classList.toggle('pp-stationery', !!theme.bunny || garden);
    root.dataset.gardenColor = fabric[0];
    root.classList.toggle('pp-tinted', !!theme.paper && tone !== inks[0][0]);
    root.style.setProperty('--pp-tone', tone);
    paintFontSize(root, fontScale);
    const page = root.querySelector('.pp-theme-page');
    paintPalette(root, page, settings, theme);
    page.querySelector('.pp-color-preview').dataset.sampleSkin = pack ? themeThumbnail(pack).kind : '';
    for (const label of page.querySelectorAll('[data-active-style]')) label.textContent = theme.name;
    page.querySelector('.pp-color-detail span').textContent = pack?.messages === 'transcript' ? '发言人颜色' : '气泡颜色';
    page.querySelector('.pp-garden-options').hidden = !garden;
    page.querySelector('#pp-fabric-label').textContent = fabric[1];
    for (const button of root.querySelectorAll('.pp-garden-colors [data-fabric]')) {
        button.setAttribute('aria-pressed', String(button.dataset.fabric === fabric[0]));
    }
    page.querySelector('.pp-paper-options').hidden = !theme.paper;
    const preset = inks.find(([hex]) => hex === tone);
    page.querySelector('#pp-color-label').textContent = preset?.[1] || tone.toUpperCase();
    const picker = page.querySelector('#pp-custom-tone');
    picker.parentElement.classList.toggle('is-custom', !preset);
    if (picker.value !== tone) picker.value = tone;
    for (const [attr, value] of [['style', theme.id], ['face', face], ['tone', tone]]) {
        for (const btn of page.querySelectorAll(`[data-${attr}]`)) {
            btn.setAttribute('aria-pressed', String(btn.dataset[attr] === value));
        }
    }
}

// Each theme remembers its own palette, typeface and text size.
function bindAppearanceTabs(page) {
    const tabs = [...page.querySelectorAll('[data-appearance-tab]')];
    const select = current => {
        for (const tab of tabs) {
            tab.setAttribute('aria-selected', String(tab === current));
            tab.tabIndex = tab === current ? 0 : -1;
            page.querySelector('#' + tab.getAttribute('aria-controls')).hidden = tab !== current;
        }
    };
    for (const [i, tab] of tabs.entries()) {
        tab.addEventListener('click', () => select(tab));
        tab.addEventListener('keydown', e => {
            const to = { ArrowRight:i+1, ArrowLeft:i-1, Home:0, End:tabs.length-1 }[e.key];
            if (to == null) return;
            e.preventDefault();
            const next = tabs[(to + tabs.length) % tabs.length];
            select(next);
            next.focus({preventScroll:true});
        });
    }
}

export function bindThemePage(root, getSettings, save, editColors) {
    const page = root.querySelector('.pp-theme-page');
    mergeRetroPreferences(getSettings());
    bindAppearanceTabs(page);
    page.querySelector('.pp-color-detail').onclick = editColors;
    const change = (options, next) => {
        const settings = getSettings();
        const previousRetro = themeAsset('ios-retro',settings);
        if (next) {
            settings.phoneTheme = next;
        } else {
            const { theme } = themeValues(settings);
            const prefs = settings.phoneAppearance ??= {};
            prefs[theme.id] = options ? { ...prefs[theme.id], ...options } : {};
        }
        if (previousRetro !== themeAsset('ios-retro',settings)) renderLibrary();
        else paintTheme(root, settings);
        save();
    };
    root.querySelector('.pp-ios-mode').addEventListener('click', event => {
        if (!event.currentTarget.hidden) change({ dark: !root.hasAttribute('data-ios-dark') });
    });
    for (const palette of root.querySelectorAll('.pp-garden-colors')) {
        palette.addEventListener('click', event => {
            const button = event.target.closest('button[data-fabric]');
            if (button && button.getAttribute('aria-pressed') !== 'true') change({ fabric: button.dataset.fabric });
        });
    }
    root.querySelector('.pp-mono-home').addEventListener('click', event => {
        const button = event.target.closest('[data-cycle],[data-size-step]');
        if (!button || root.dataset.theme !== 'mono') return;
        const { palette, fontScale } = themeValues(getSettings());
        if (button.dataset.cycle) {
            const colors = palettes.mono;
            const i = colors.indexOf(palette) + Number(button.dataset.cycle);
            change({ palette: colors[(i + colors.length) % colors.length] });
        } else {
            change({ fontScale: fontScale + Number(button.dataset.sizeStep) * fontSize.step });
        }
    });
    const slider = page.querySelector('#pp-font-size');
    slider.addEventListener('input', () => paintFontSize(root, slider.valueAsNumber));
    slider.addEventListener('change', () => change({ fontScale: slider.valueAsNumber }));
    page.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (!button || button.getAttribute('aria-pressed') === 'true') return;
        const { style, face, tone } = button.dataset;
        if (style) change(null, style);
        else if (tone) change({ color: tone });
        else if (button.dataset.swatch) change({ palette: button.dataset.swatch });
        else if (face) change({ font: face });
        else if (button.id === 'pp-size-down') change({ fontScale: slider.valueAsNumber - fontSize.step });
        else if (button.id === 'pp-size-up') change({ fontScale: slider.valueAsNumber + fontSize.step });
        else if (button.id === 'pp-size-reset') change({ fontScale: fontSize.normal });
        else if (button.classList.contains('pp-theme-reset')) change(null);
    });
    page.querySelector('#pp-ios-color').addEventListener('input', event => change({ palette: event.target.value }));
    page.querySelector('#pp-custom-tone').addEventListener('input', event => change({ color: event.target.value }));
    const renderLibrary = bindLibrary({root,page,themes,faces,palettes,getSettings,save,template:themePage,
        paint:()=>paintTheme(root,getSettings()),});
    paintTheme(root, getSettings());
}
