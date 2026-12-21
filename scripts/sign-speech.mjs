// Run before publishing a change to server/pocket-phone-speech.mjs.
import { generateKeyPairSync, createPublicKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';

const keyPath = process.env.POCKET_PHONE_RELEASE_KEY_FILE || join(homedir(), '.config/st-pocket-phone/speech-release.pem');
const file = name => new URL('../server/' + name, import.meta.url);
const trust = file('speech-public.txt');
if (process.argv.includes('--init') && !existsSync(keyPath) && !existsSync(trust)) {
    mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
    const { privateKey } = generateKeyPairSync('ed25519');
    writeFileSync(keyPath, privateKey.export({type:'pkcs8', format:'pem'}), { flag:'wx', mode:0o600 });
}
const key = readFileSync(keyPath);
const publicKey = createPublicKey(key).export({type:'spki', format:'pem'});
if (!existsSync(trust) && process.argv.includes('--init')) writeFileSync(trust, publicKey, {flag:'wx'});
if (readFileSync(trust, 'utf8') !== publicKey) throw Error('Release key does not match the installed trust root');
const meta = file('speech-signature.json');
const revision = (existsSync(meta) ? JSON.parse(readFileSync(meta)).revision : 0) + 1;
const code = readFileSync(file('pocket-phone-speech.mjs'));
const payload = Buffer.concat([Buffer.from('pocket-phone-speech/' + revision + '\n'), code]);
writeFileSync(meta, JSON.stringify({revision, signature:sign(null, payload, key).toString('base64')}, null, 2) + '\n');
console.log('Signed speech release', revision);
