import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phoneNavigation, themeValues } from '../phone-ui.js';

test('the gallery stays newest first across renders and keeps the pencil fallback', () => {
    const gallery = () => Array.from(phoneNavigation().matchAll(/data-style="([^"]+)"/g), match => match[1]);
    const order = ['line', 'mono', 'garden', 'cherry-tea', 'bunny-post', 'mint', 'ink'];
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

test('sticker import is a home app on all three layouts and More stays accessible', () => {
    const html = phoneNavigation();
    for (const layout of ['pp-app-grid', 'pp-mono-home', 'pp-line-services']) {
        const nav = html.split(`<nav class="${layout}"`)[1].split('</nav>')[0];
        assert.equal(nav.match(/data-tab="stickers"/g)?.length, 1, layout);
        assert.match(nav, /data-tab="stickers"[^]*?表情包/);
        assert.doesNotMatch(nav, /undefined/);
    }
    const header = html.split('</header>')[0];
    assert.doesNotMatch(header, /data-tab="stickers"/);
    assert.match(header, /class="pp-home-more" data-tab="more"/);
    assert.match(html, /class="pp-line-dock"[^]*?data-tab="more"/);
});
