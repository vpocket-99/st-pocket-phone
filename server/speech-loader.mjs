// Installed once in Tavern's plugins directory. Only the administrator chooses
// the extension directory, gateway and release key. No browser update endpoint.
import { readFile, rename, writeFile, stat, open } from 'node:fs/promises';
import { verify, createPublicKey, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import express from 'express';

export const info = { id:'pocket-phone-speech', name:'Pocket Phone Speech', description:'Local voice relay' };

async function limitedRead(path, limit) {
    const file = await open(path, 'r');
    try {
        const buffer = Buffer.alloc(limit + 1);
        let length = 0;
        while (length < buffer.length) {
            const { bytesRead } = await file.read(buffer, length, buffer.length - length);
            if (!bytesRead) break;
            length += bytesRead;
        }
        if (length > limit) throw Error('Speech release too large');
        return buffer.subarray(0, length);
    } finally { await file.close(); }
}

export async function init(router) {
    const settings = new URL('./.pocket-phone-speech/', import.meta.url);
    const { directory, publicKey } = JSON.parse(await readFile(new URL('installation.json', settings)));
    const { origin } = JSON.parse(await readFile(new URL('./pocket-phone-speech.json', import.meta.url)));
    const key = createPublicKey(publicKey);
    const cache = new URL('active.json', settings);
    const signaturePath = join(directory, 'server', 'speech-signature.json');
    let active, stamp, pending;

    async function activate(release, persist) {
        const { revision, signature, code } = release;
        if (!Number.isSafeInteger(revision) || revision < 1 || typeof code !== 'string' || typeof signature !== 'string') throw Error('Invalid release');
        const bytes = Buffer.from(code, 'base64');
        if (!verify(null, Buffer.concat([Buffer.from('pocket-phone-speech/' + revision + '\n'), bytes]), key, Buffer.from(signature, 'base64'))) throw Error('Invalid release signature');
        if (active && revision <= active.revision) {
            if (revision === active.revision && signature === active.signature) return;
            throw Error('Older or conflicting release');
        }
        // Import the verified bytes rather than reopening a mutable file.
        const version = await import('data:text/javascript;base64,' + bytes.toString('base64'));
        const routes = express.Router();
        version.registerSpeechRoutes(routes, origin);
        if (persist) {
            const temporary = new URL('active-' + randomUUID() + '.tmp', settings);
            await writeFile(temporary, JSON.stringify(release), {flag:'wx', mode:0o600});
            await rename(temporary, cache);
        }
        active = { revision, signature, routes };
    }

    async function refresh() {
        const s = await stat(signaturePath, {bigint:true});
        const next = [s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/');
        if (stamp === next) return;
        const meta = JSON.parse(await limitedRead(signaturePath, 2048));
        const code = await limitedRead(join(directory, 'server', 'pocket-phone-speech.mjs'), 256 * 1024);
        await activate({...meta, code:code.toString('base64')}, true);
        stamp = next;
    }

    try { await activate(JSON.parse(await readFile(cache)), false); }
    catch (e) { if (e.code !== 'ENOENT') throw Error('Cannot validate cached speech release'); }
    router.use(async (req, res, next) => {
        try {
            pending ??= refresh().finally(() => { pending = null; });
            await pending;
        } catch {
            if (!active) return res.status(503).set('Cache-Control','no-store').json({error:'speech_update_unavailable'});
            res.set('X-Pocket-Speech-Update','pending');
        }
        res.set('X-Pocket-Speech-Revision', String(active.revision));
        return active.routes(req, res, next);
    });
}
