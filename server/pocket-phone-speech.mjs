// Optional SillyTavern server plugin. The administrator selects one HTTPS
// origin, independently of browser settings. No user credentials on disk.
import { readFile } from 'node:fs/promises';

export const info = {
    id: 'pocket-phone-speech',
    name: 'Pocket Phone Speech',
    description: 'Voice checks and synthesis for a configured speech gateway.',
};

function configuredOrigin(value) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.origin !== value) throw new Error('Expected one HTTPS origin');
    return url.origin;
}

export async function init(router) {
    let origin;
    try {
        const config = JSON.parse(await readFile(new URL('./pocket-phone-speech.json', import.meta.url), 'utf8'));
        origin = configuredOrigin(config.origin);
    } catch {
        console.warn('Pocket Phone Speech disabled. Check the HTTPS origin in plugins/pocket-phone-speech.json.');
        return;
    }
    registerSpeechRoutes(router, origin);
}

// Accept only the four speech operations. Never forward cookies, incoming
// headers, arbitrary URLs, upstream error payloads, or whole voice profiles.
export function registerSpeechRoutes(router, allowedOrigin, request = fetch) {
    const origin = configuredOrigin(allowedOrigin);
    const catalog = origin + '/openrouter/api/v1/models?output_modalities=speech';
    const voices = origin + '/elevenlabs/v2/voices?page_size=10';
    const compatible = origin + '/openrouter/api/v1/audio/speech';
    const native = origin + '/elevenlabs/v1/text-to-speech/';
    const valid = (s, max) => typeof s === 'string' && s.trim() && s.length <= max;
    router.get('/status', (_req, res) => res.set('Cache-Control', 'no-store').json({ origin, version: 1 }));
    router.post('/request', async (req, res) => {
        res.set('Cache-Control', 'no-store').set('X-Pocket-Speech', '1');
        const fail = (status, error) => res.status(status).json({ error });
        const token = req.get('X-Pocket-Voice-Key') || '';
        if (!/^[\x21-\x7e]{1,4096}$/.test(token)) return fail(401, 'missing_key');
        const { url, body } = req.body || {};
        let data;
        if (url === catalog || url === voices) {
            if (body != null) return fail(400, 'bad_parameters');
        } else if (url === compatible) {
            if (!valid(body?.input, 10000) || !valid(body.model, 256) || !valid(body.voice, 150)) return fail(400, 'bad_parameters');
            data = { input: body.input, model: body.model, voice: body.voice, response_format: 'mp3' };
        } else if (typeof url === 'string' && url.startsWith(native)
            && /^[A-Za-z0-9_-]{1,150}\/stream\?output_format=mp3_44100_128$/.test(url.slice(native.length))) {
            if (!valid(body?.text, 10000) || !valid(body.model_id, 256)) return fail(400, 'bad_parameters');
            data = { text: body.text, model_id: body.model_id };
        } else return fail(403, 'address_mismatch');

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), data ? 90000 : 18000);
        res.once('close', () => controller.abort());
        try {
            const headers = { Authorization: 'Bearer ' + token };
            if (data) headers['Content-Type'] = 'application/json';
            const upstream = await request(url, {
                method: data ? 'POST' : 'GET', headers, signal: controller.signal,
                body: data ? JSON.stringify(data) : undefined, redirect: 'error', credentials: 'omit',
            });
            if (!upstream.ok) {
                const error = await upstream.json().catch(() => null);
                const code = error?.detail?.status || error?.error;
                const reason = ['voice_not_found','unknown_voice'].includes(code) ? 'unknown_voice'
                    : ['missing_permissions','permission'].includes(code) ? 'permission' : 'upstream';
                return fail(upstream.status, reason);
            }
            if (data) {
                if (!/^(audio\/|application\/octet-stream)/i.test(upstream.headers.get('content-type') || '')) {
                    await upstream.body?.cancel();
                    return fail(502, 'invalid_audio');
                }
                const audio = Buffer.from(await upstream.arrayBuffer());
                if (!audio.length) return fail(502, 'invalid_audio');
                return res.type('audio/mpeg').send(audio);
            }
            const result = await upstream.json();
            if (url === voices && Array.isArray(result.voices)) return res.json({ count: result.voices.length });
            if (url === catalog && Array.isArray(result.data)) {
                return res.json({ data: result.data.filter(m => valid(m?.id, 256)).map(m => ({
                    id: m.id, supported_voices: Array.isArray(m.supported_voices) ? m.supported_voices.slice(0, 1) : [],
                })) });
            }
            return fail(502, 'invalid_catalog');
        } catch {
            if (!res.destroyed && !res.headersSent) return fail(controller.signal.aborted ? 504 : 502, 'gateway_unreachable');
        } finally {
            clearTimeout(timeout);
        }
    });
}
