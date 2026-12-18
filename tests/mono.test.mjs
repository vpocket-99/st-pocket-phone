import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floatingBubble, phoneNavigation, showHomeClock, themeValues } from '../phone-ui.js';

test('matte silver is opt-in and has its own font preferences and floating shortcut', () => {
    const phoneAppearance = { garden: { fabric: 'sky', fontScale: 85 } };
    const settings = { phoneTheme: 'mono', phoneAppearance };
    assert.equal(themeValues(settings).theme.id, 'mono');
    assert.equal(themeValues(settings).face, 'notosanssc');
    assert.equal(themeValues(settings).fontScale, 100);
    phoneAppearance.mono = { font: 'maiyuan', fontScale: 120 };
    assert.equal(themeValues(settings).face, 'maiyuan');
    assert.equal(themeValues(settings).fontScale, 120);
    const garden = themeValues({ phoneTheme: 'garden', phoneAppearance });
    assert.equal(garden.fabric[0], 'sky');
    assert.equal(garden.fontScale, 85);
    assert.equal(themeValues({ phoneAppearance }).theme.id, 'ink');
    assert.match(floatingBubble(settings).html, /data-theme="mono"/);
    assert.doesNotMatch(floatingBubble(settings).html, /undefined/);
});

test('the silver desktop has ten distinct shortcuts and a clock that follows the local date', t => {
    const markup = phoneNavigation().split('<nav class="pp-mono-home"')[1].split('</nav>')[0];
    const tabs = [...markup.matchAll(/data-tab="([^"]+)"/g)].map(match => match[1]);
    assert.equal(tabs.at(-1), 'more');
    assert.deepEqual(tabs.sort(), ['api', 'character-voice', 'contact', 'memory', 'more', 'preset', 'roster', 'sms', 'stickers', 'theme']);
    assert.equal(markup.match(/data-cycle=/g).length, 2);
    assert.equal(markup.match(/data-size-step=/g).length, 2);
    const clock = { setAttribute(key, value) { this[key] = value; } };
    const root = {
        dataset: { theme: 'mono' },
        querySelector: sel => sel === '.pp-mono-clock' ? clock : { isConnected: true },
    };
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date(2026, 11, 31, 23, 59, 59) });
    showHomeClock(root, true);
    assert.equal(clock.dateTime, '2026-12-31T23:59');
    t.mock.timers.tick(1000);
    assert.equal(clock.dateTime, '2027-01-01T00:00');
    assert.match(clock['aria-label'], /00:00.*01 \/ 01.*星期五/);
    assert.match(clock.innerHTML, /<b>00<\/b>.*<b>00<\/b>/);
    assert.match(clock.innerHTML, /January 1.*Friday/);
    showHomeClock(root, false);
    t.mock.timers.tick(60000);
    assert.equal(clock.dateTime, '2027-01-01T00:00');
});

test('each theme keeps its own palette, including legacy custom ink and garden colours', () => {
    const phoneAppearance = { ink: {color:'#4a7b92'}, garden: {fabric:'sky'} };
    const options = phoneTheme => themeValues({phoneTheme, phoneAppearance});
    for (const [id, original, selected] of [
        ['mint','mint','violet'], ['mono','silver','seafoam'],
        ['bunny-post','meadow','blue'], ['cherry-tea','peach','pink'],
    ]) {
        phoneAppearance[id] = {palette: 'missing'};
        assert.equal(options(id).palette, original);
        const before = floatingBubble({phoneTheme:id, phoneAppearance});
        phoneAppearance[id].palette = selected;
        assert.equal(options(id).palette, selected);
        assert.notEqual(floatingBubble({phoneTheme:id, phoneAppearance}).key, before.key);
    }
    assert.equal(options('mono').palette, 'seafoam');
    assert.equal(options('mint').palette, 'violet');
    assert.equal(options('ink').tone, '#4a7b92');
    assert.equal(options('garden').fabric[0], 'sky');
});
