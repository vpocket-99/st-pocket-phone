import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bubbleTextColor, floatingBubble, phoneNavigation, themeValues } from '../phone-ui.js';

test('the gallery stays newest first across renders and keeps the pencil fallback', () => {
    const gallery = () => Array.from(phoneNavigation().matchAll(/data-style="([^"]+)"/g), match => match[1]);
    const order = ['ios', 'line', 'mono', 'garden', 'cherry-tea', 'bunny-post', 'mint', 'ink'];
    assert.deepEqual(gallery(), order);
    assert.equal(themeValues({}).theme.id, 'ink');
    assert.deepEqual(gallery(), order);
});

test('text size follows the active theme, with 100% for existing profiles', () => {
    const phoneAppearance = { 'bunny-post': { font: 'maiyuan', fontScale: 125 }, mint: { fontScale: 85 } };
    const options = phoneTheme => themeValues({ phoneTheme, phoneAppearance });
    assert.equal(options('bunny-post').fontScale, 125);
    assert.equal(options('bunny-post').face, 'maiyuan');
    assert.equal(options('mint').fontScale, 85);
    assert.equal(options('cherry-tea').fontScale, 100);
    assert.equal(themeValues({}).fontScale, 100);
});

test('invalid text sizes fall back or snap to supported slider values', () => {
    const scale = fontScale => themeValues({ phoneAppearance: { ink: { fontScale } } }).fontScale;
    for (const invalid of [null, '120%', NaN, Infinity]) assert.equal(scale(invalid), 100);
    assert.equal(scale(0), 80);
    assert.equal(scale(118), 120);
    assert.equal(scale(500), 140);
});

test('existing settings keep the pencil fallback, custom ink and mint font', () => {
    assert.equal(themeValues({}).theme.id, 'ink');
    assert.equal(themeValues({ phoneTheme: 'unknown' }).theme.id, 'ink');
    const phoneAppearance = { ink: { color: '#C37589' }, mint: { font: 'notoserifsc' } };
    assert.equal(themeValues({ phoneAppearance }).tone, '#c37589');
    assert.equal(themeValues({ phoneAppearance, phoneTheme: 'mint' }).face, 'notoserifsc');
});

test('bunny themes have distinct default fonts and accept explicit host font selection', () => {
    const settings = { phoneTheme: 'bunny-post', phoneAppearance: {} };
    const post = settings.phoneAppearance['bunny-post'] = { font: 'default' };
    assert.equal(themeValues(settings).face, 'default');
    settings.phoneTheme = 'cherry-tea';
    assert.equal(themeValues(settings).face, 'zcoolkuaile');
    settings.phoneAppearance['cherry-tea'] = { font: 'notosanssc' };
    settings.phoneTheme = 'bunny-post';
    delete post.font;
    assert.equal(themeValues(settings).face, 'wenkai');
    settings.phoneTheme = 'cherry-tea';
    assert.equal(themeValues(settings).face, 'notosanssc');
});

test('LINE is opt-in and keeps its own font, scale and sky palette', () => {
    const settings = { phoneTheme: 'line', phoneAppearance: { mint: { palette: 'pink' } } };
    const line = themeValues(settings);
    assert.equal(line.theme.name, 'LINE 晴空');
    assert.equal(line.face, 'notosanssc');
    assert.equal(line.palette, 'line');
    settings.phoneAppearance.line = { palette: 'violet', fontScale: 115, font: 'maiyuan' };
    const changed = themeValues(settings);
    assert.equal(changed.palette, 'violet');
    assert.equal(changed.fontScale, 115);
    assert.equal(changed.face, 'maiyuan');
    settings.phoneTheme = 'mint';
    assert.equal(themeValues(settings).palette, 'pink');
    assert.equal(themeValues(settings).fontScale, 100);
});

test('iOS starts in light mode and keeps its night setting independent of other themes', () => {
    const settings = { phoneTheme: 'ios', phoneAppearance: {} };
    const light = themeValues(settings);
    assert.equal(light.theme.name, 'iOS 短信');
    assert.equal(light.face, 'system');
    assert.equal(light.dark, false);
    settings.phoneAppearance.ios = { dark: true, fontScale: 115, font: 'wenkai' };
    const night = themeValues(settings);
    assert.equal(night.dark, true);
    assert.equal(night.face, 'wenkai');
    assert.equal(night.fontScale, 115);
    assert.equal(themeValues({ ...settings, phoneTheme: 'line' }).dark, false);
    assert.equal(themeValues(structuredClone(settings)).dark, true);
    settings.phoneAppearance.ios = { dark: 'false' };
    assert.equal(themeValues(settings).dark, false);
    const header = phoneNavigation().split('</header>')[0];
    assert.equal(header.match(/class="pp-toolbar-btn pp-ios-mode"/g)?.length, 1);
    assert.match(header, /aria-label="夜间模式" aria-pressed="false"/);
});

test('iOS colours are isolated, validated and restored independently of day or night', () => {
    const settings = { phoneTheme:'ios', phoneAppearance:{ ios:{}, line:{palette:'pink'} } };
    const ios = settings.phoneAppearance.ios;
    assert.equal(themeValues(settings).palette, 'system');
    for (const palette of ['system','blue','pink','violet','mint','peach','#123abc']) {
        Object.assign(ios, {palette, dark:true});
        const restored = themeValues(JSON.parse(JSON.stringify(settings)));
        assert.equal(restored.palette, palette);
        assert.equal(restored.dark, true);
        assert.equal(themeValues({...settings, phoneTheme:'line'}).palette, 'pink');
        ios.dark = false;
        assert.equal(themeValues(settings).palette, palette);
    }
    ios.palette = '#123ABC';
    assert.match(floatingBubble(settings).html, /--pp-orb:#123abc/);
    ios.palette = '#B6DDFF';
    assert.equal(themeValues(settings).palette, 'blue');
    ios.palette = '#007AFF';
    assert.equal(themeValues(settings).palette, 'system');
    for (const bad of ['#12', 'silver', 'red;display:none', 'url(x)', '#fa77ee"', null, ['#123abc']]) {
        ios.palette = bad;
        assert.equal(themeValues(settings).palette, 'system');
        assert.doesNotMatch(floatingBubble(settings).html, /--pp-orb/);
    }
    assert.equal(bubbleTextColor('#ffffee'), '#000');
    assert.equal(bubbleTextColor('#330022'), '#fff');
    assert.equal(phoneNavigation().match(/id="pp-ios-color"/g)?.length, 1);
});

test('iOS uses the shared flower palette below the gallery and the same colour picker as ink', () => {
    const page = phoneNavigation().split('class="pp-theme-inner"')[1];
    const palette = page.slice(page.indexOf('class="pp-color-options"'), page.indexOf('class="pp-size-heading"'));
    assert.ok(page.indexOf('class="pp-styles"') < page.indexOf('class="pp-color-options"'));
    assert.equal(palette.match(/data-swatch><svg/g)?.length, 6);
    assert.equal(palette.match(/<label class="pp-custom-color/g)?.length, 2);
    for (const [palette, hex] of [['blue','#b6ddff'],['pink','#ffc4da'],['violet','#d9c8ff'],['mint','#afe9d7'],['peach','#ffd2ad']]) {
        const profile = {phoneTheme:'ios', phoneAppearance:{ios:{palette:hex}}};
        assert.equal(themeValues(profile).palette, palette);
        assert.equal(bubbleTextColor(hex), '#000');
    }
});

test('sticker import is a home app on all four layouts and More stays accessible', () => {
    const html = phoneNavigation();
    for (const layout of ['pp-app-grid', 'pp-mono-home', 'pp-line-services', 'pp-ios-tools']) {
        const nav = html.split(`<nav class="${layout}"`)[1].split('</nav>')[0];
        assert.equal(nav.match(/data-tab="stickers"/g)?.length, 1, layout);
        assert.match(nav, /data-tab="stickers"[^]*?表情包/);
        assert.doesNotMatch(nav, /undefined/);
    }
    const header = html.split('</header>')[0];
    assert.doesNotMatch(header, /data-tab="stickers"/);
    assert.match(header, /class="pp-home-more" data-tab="more"/);
    assert.match(html, /class="pp-line-dock"[^]*?data-tab="more"/);
    assert.match(html, /class="pp-ios-tools"[^]*?data-tab="more"/);
});
