import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gardenCalendar, themeValues } from '../phone-ui.js';

test('the garden defaults to rose and keeps its fabric separate from ink and font settings', () => {
    const settings = { phoneTheme: 'garden', phoneAppearance: { ink: { color: '#c37589' } } };
    assert.equal(themeValues(settings).fabric[0], 'rose');
    assert.equal(themeValues(settings).face, 'wenkai');
    settings.phoneAppearance.garden = { font: 'default', fabric: 'unknown' };
    assert.equal(themeValues(settings).fabric[0], 'rose');
    for (const id of ['honey', 'sky', 'sage', 'lilac', 'rose']) {
        settings.phoneAppearance.garden.fabric = id;
        assert.equal(themeValues(settings).fabric[0], id);
        assert.equal(themeValues(settings).face, 'default');
    }
    assert.equal(themeValues({ ...settings, phoneTheme: 'ink' }).tone, '#c37589');
});

test('the calendar places the first day, marks only today, and covers 4 to 6 weeks', () => {
    for (const [year, month, last, column] of [[2024, 2, 29, 5], [2026, 2, 28, 1], [2026, 5, 31, 6], [2026, 12, 31, 3]]) {
        const html = gardenCalendar(new Date(year, month - 1, last));
        assert.ok(html.includes('grid-column:' + column + '"'));
        assert.equal(html.match(/aria-current="date"/g).length, 1);
        assert.ok(html.includes('aria-current="date">' + last + '</span>'));
        assert.equal(html.match(/>\d+<\/span>/g).length, last);
    }
});

test('all handwritten months render, including when today is the first day of the year', () => {
    for (let month = 0; month < 12; month++) {
        const html = gardenCalendar(new Date(2027, month, 1));
        assert.match(html, /class="pp-garden-month">\s*<svg/);
        assert.match(html, /grid-column:\d" aria-current="date">1<\/span>/);
        assert.doesNotMatch(html, /NaN|undefined/);
    }
});
