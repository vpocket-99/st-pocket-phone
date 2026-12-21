import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../' + name, import.meta.url));

test('release includes a signed relay and a matching first-install trust root', () => {
    const key = read('server/speech-public.txt');
    const { revision, signature } = JSON.parse(read('server/speech-signature.json'));
    assert.ok(Number.isSafeInteger(revision) && revision > 0);
    const bytes = Buffer.concat([Buffer.from('pocket-phone-speech/' + revision + '\n'), read('server/pocket-phone-speech.mjs')]);
    assert.ok(verify(null, bytes, key, Buffer.from(signature, 'base64')));
    const installer = read('installer/install.cjs').toString();
    assert.ok(installer.includes(key.toString()));
    assert.ok(installer.includes(createHash('sha256').update(read('server/speech-loader.mjs')).digest('hex')));
});
