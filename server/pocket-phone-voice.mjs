// A SillyTavern server plugin. The private credential never enters a browser
// setting, an extension backup, or a request to a user-provided destination.
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const info = {
    id: 'pocket-phone-voice',
    name: 'Pocket Phone Voice',
    description: 'Local voice synthesis through the saved 7verse gateway.',
};

const gateway = 'https://api.aiproxy.7verse.ai';
const models = {
    elevenlabs: ['eleven_multilingual_v2', 'eleven_v4', 'eleven_v4_turbo', 'eleven_v3', 'eleven_turbo_v2_5', 'eleven_flash_v2_5'],
    minimax: ['speech-2.8-hd', 'speech-2.8-turbo'],
};

export function speechRequest({ family, text, model, voiceId } = {}) {
    if (!Object.hasOwn(models, family) || !models[family].includes(model)
        || typeof voiceId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(voiceId)
        || typeof text !== 'string' || !text.trim()) return null;
    if (family === 'minimax') {
        return {
            url: gateway + '/openrouter/api/v1/audio/speech',
            body: { model: 'minimax/' + model, input: text, voice: voiceId, response_format: 'mp3' },
        };
    }
    return {
        url: gateway + '/elevenlabs/v1/text-to-speech/' + voiceId + '/stream',
        body: { model_id: model, text },
    };
}

export function init(router) {
    router.post('/speak', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!['::1','127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
            || !req.user?.profile?.admin || !req.is('application/json')) {
            return res.status(403).json({ error: 'local_only' });
        }
        const request = speechRequest(req.body);
        if (!request) return res.status(400).json({ error: 'invalid_voice_request' });
        const controller = new AbortController();
        res.on('close', () => controller.abort());
        let key;
        try {
            key = (await readFile(join(homedir(), '.config/fizzz-gateway/api-key'), 'utf8')).trim();
        } catch { /* report missing file without exposing its contents */ }
        if (!key) return res.status(503).json({ error: 'missing_key' });
        try {
            const response = await fetch(request.url, {
                method: 'POST', redirect: 'error',
                headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
                body: JSON.stringify(request.body),
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
            });
            if (!response.ok) {
                const status = response.status;
                const detail = await response.text();
                const error = /unknown voice|voice_not_found|invalid voice|voice id.*not found/i.test(detail)
                    ? 'unknown_voice' : /missing_permissions/i.test(detail) ? 'permission' : 'upstream';
                return res.status(status).json({ error });
            }
            if (!response.headers.get('content-type')?.startsWith('audio/')) {
                return res.status(502).json({ error: 'invalid_audio' });
            }
            const audio = Buffer.from(await response.arrayBuffer());
            if (!audio.length) return res.status(502).json({ error: 'invalid_audio' });
            res.type('audio/mpeg').send(audio);
        } catch {
            if (!res.destroyed) res.status(502).json({ error: 'unreachable' });
        }
    });
}
