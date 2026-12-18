import { plainSpeech, splitTranslation } from './conversation.js';

export const voiceDefaults = {
    elevenlabs: { name: 'George', id: 'JBFqnCBsd6RMkjVDRZzb' },
    minimax: { name: 'English_expressive_narrator', id: 'English_expressive_narrator' },
};

// A saved connector may have its own old ID. Otherwise it uses the same
// character voice as the built-in provider whose protocol it speaks.
export function resolveVoiceId(override, provider, family = provider) {
    const legacy = override.activeVoiceProviderId === provider ? override.voiceId : '';
    const saved = provider === 'minimax' ? override.voiceMinimax
        : provider === 'elevenlabs' ? override.voiceElevenLabs : override.voiceByProvider?.[provider];
    const id = String(saved ?? legacy ?? '').trim();
    if (!id && provider !== family && Object.hasOwn(voiceDefaults, family)) {
        return resolveVoiceId(override, family);
    }
    return id;
}

export function characterVoiceIds(override = {}) {
    const ids = { elevenlabs: resolveVoiceId(override, 'elevenlabs'), minimax: resolveVoiceId(override, 'minimax') };
    const custom = new Set([...Object.keys(override.voiceByProvider || {}), override.activeVoiceProviderId]);
    for (const id of custom) {
        if (!id || id in ids) continue;
        const value = resolveVoiceId(override, id);
        if (value) ids[id] = value;
    }
    return ids;
}

export function saveCharacterVoiceIds(override, ids) {
    for (const [provider, value] of Object.entries(ids)) {
        const id = String(value || '').trim();
        if (provider === 'elevenlabs') override.voiceElevenLabs = id;
        else if (provider === 'minimax') override.voiceMinimax = id;
        else {
            override.voiceByProvider = { ...override.voiceByProvider };
            if (id) override.voiceByProvider[provider] = id;
            else delete override.voiceByProvider[provider];
        }
        // Retire the previous single-ID slot once its value has been saved.
        if (override.activeVoiceProviderId === provider) {
            delete override.voiceId;
            delete override.activeVoiceProviderId;
        }
    }
}

export function voiceScript(raw, family, model) {
    const { original } = splitTranslation(raw);
    if (family === 'minimax') {
        const emotion = original.match(/^\s*\[(happy|sad|angry|fearful|disgusted|surprised|calm|fluent|whisper)\]/i)?.[1]?.toLowerCase();
        return { text: original.replace(/\[[^\[\]]*\]|［[^［］]*］/g, ' ').trim(), emotion };
    }
    // Keep supported performance cues, but don't let prose stage directions
    // become speech when the model treats an unknown tag as literal words.
    if (/^eleven_v[34]/.test(model)) {
        const text = original.replace(/\[([^\[\]]*)\]|［([^［］]*)］/g, (_, a, b) => {
            const cue = (a ?? b).trim();
            return /^(laughs|sighs|whispers|excited|worried|curious|frustrated|sorrowful|calm|mischievously|shouts|tired|clears throat|gasps|pause|short pause|long pause)$/i.test(cue) ? '[' + cue + ']' : ' ';
        });
        return { text: text.trim() };
    }
    return { text: plainSpeech(original) };
}

// Split only transport requests. The transcript and total playback have no
// length or chunk-count limit. Do not divide a code point or an audio tag.
export function* voiceParts(text) {
    let part = '';
    for (const match of text.matchAll(/\[[^\[\]]*\]|<#[\d.]+#>|\((?:laughs|chuckle|coughs|clear-throat|groans|breath|pant|inhale|exhale|gasps|sniffs|sighs|snorts|burps|lip-smacking|humming|hissing|emm|sneezes)\)|[\s\S]/giu)) {
        const token = match[0];
        if ((part.length >= 3000 && /[。！？!?…\n.]/u.test(part.at(-1))) || part.length + token.length > 4000) {
            if (part) yield part;
            part = '';
        }
        part += token;
    }
    if (part) yield part;
}

function directRequest({ family, url, key, ...request }) {
    if (!key) throw new Error('请填写该服务商的 API Key');
    let address;
    try { address = new URL(url); } catch { throw new Error('请填写有效的 API 地址'); }
    if ((address.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(address.hostname))
        || address.username || address.password || address.search || address.hash) {
        throw new Error('请使用 HTTPS 服务地址或本机地址');
    }
    const base = address.href.replace(/\/+$/, '').replace(/\/v1$/, '');
    const { model, text, voiceId, emotion } = request;
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key };
    if (family === 'minimax') {
        return { url: base + '/v1/t2a_v2', headers, body: {
            model, text, stream: false, output_format: 'hex',
            voice_setting: { voice_id: voiceId, emotion }, audio_setting: { format: 'mp3' },
        } };
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(voiceId)) throw new Error('请检查 ElevenLabs 的 Voice ID');
    return {
        url: base + '/v1/text-to-speech/' + voiceId + '/stream',
        headers: { 'Content-Type': 'application/json', 'xi-api-key': key },
        body: { model_id: model, text },
    };
}

function audioError(status, code) {
    if (code === 'unknown_voice') return '此账号无法使用该音色，请检查 Voice ID 或留空试用默认音色';
    if (code === 'invalid_voice_request') return '请检查模型和 Voice ID';
    if (code === 'missing_key') return '本机没有可用的 7verse 密钥';
    if (code === 'local_only') return '请使用本机酒馆管理员账号';
    if (code === 'permission') return '当前账号没有访问这个语音资源的权限';
    if (status === 401) return '语音服务鉴权失败，请检查所选连接';
    if (status === 429) return '语音请求过于频繁，请稍后再试';
    return '语音请求失败（' + status + '），请检查模型和音色';
}

export async function fetchVoiceAudio(options, text, emotion, signal, getHeaders) {
    const { family, model, connection } = options;
    if (!Object.hasOwn(voiceDefaults, family)) throw new Error('请选用 ElevenLabs 或 MiniMax 接口');
    if (!model) throw new Error('请选择语音模型');
    const voiceId = options.voiceId || voiceDefaults[family].id;
    const gateway = connection === 'gateway';
    const { url, headers, body } = gateway ? {
        url: '/api/plugins/pocket-phone-voice/speak', headers: getHeaders(),
        body: { family, model, voiceId, text },
    } : directRequest({ ...options, text, voiceId, emotion });
    let response;
    try {
        response = await fetch(url, {
            method: 'POST', headers, body: JSON.stringify(body), signal,
            credentials: gateway ? 'same-origin' : 'omit', redirect: 'error', cache: 'no-store',
        });
    } catch {
        throw new Error('语音服务连接失败，请检查地址和网络');
    }
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (gateway && response.status === 404 && !data?.error) throw new Error('请用小手机启动脚本开启本地语音服务');
        const code = data?.detail?.status === 'voice_not_found' ? 'unknown_voice' : data?.error;
        throw new Error(audioError(response.status, code));
    }
    if (!gateway && family === 'minimax') {
        const result = await response.json();
        const hex = result.data?.audio;
        if (!hex || !/^(?:[a-f0-9]{2})+$/i.test(hex)) {
            throw new Error('MiniMax 没有返回音频，请检查模型、音色和密钥');
        }
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        return new Blob([bytes], { type: 'audio/mpeg' });
    }
    const audio = await response.blob();
    if (!audio.size || !audio.type.startsWith('audio/')) throw new Error('没有收到可播放的音频');
    return audio;
}
