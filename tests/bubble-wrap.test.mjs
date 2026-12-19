import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector.trim(), body]);

function rule(selector) {
    const match = rules.find(([name]) => name === selector);
    assert.ok(match, `Missing style for ${selector}`);
    return match[1];
}

test('bilingual bubbles use the space left after reserving the receipt, including in LINE without avatars', () => {
    assert.match(rule('.pp-bubble-with-receipt > .pocket-phone-bubble'), /max-width:\s*100%/);
    assert.match(rule('.pp-i18n-toggle'), /max-width:\s*100%/);
    for (const [selector, body] of rules) {
        if (!selector.endsWith('.pocket-phone-bubble.has-i18n')) continue;
        assert.doesNotMatch(body, /max-width:\s*(?!100%)[\d.]+%/, selector);
        assert.doesNotMatch(body, /min-width:\s*[\d.]+(?:em|rem|px)/, selector);
    }
});

test('plain text, original and translation keep manual breaks and only split oversized words', () => {
    const bubble = rule('.pocket-phone-bubble');
    assert.match(bubble, /word-break:\s*normal/);
    assert.match(bubble, /overflow-wrap:\s*break-word/);
    for (const selector of ['.pocket-phone-bubble', '.pp-bubble-original', '.pp-bubble-i18n']) {
        assert.match(rule(selector), /white-space:\s*pre-wrap/);
        for (const [name, body] of rules) {
            if (!name.endsWith(selector)) continue;
            assert.doesNotMatch(body, /word-break:\s*(?:break-all|break-word)|(?:line-break|overflow-wrap):\s*anywhere/, name);
        }
    }
});
