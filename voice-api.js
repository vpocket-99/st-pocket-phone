import { mapVoiceDirections, plainSpeech, splitTranslation, stripVoicePauses } from './conversation.js';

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

const MINIMAX_SOUND = /^(?:laughs|chuckle|coughs|clear-throat|groans|breath|pant|inhale|exhale|gasps|sniffs|sighs|snorts|burps|lip-smacking|humming|hissing|emm|sneezes)$/;

export function voiceScript(raw, family, model) {
    const { original } = splitTranslation(raw);
    if (family === 'minimax') {
        const v28 = /^speech-2\.8-(?:hd|turbo)$/i.test(model);
        const v26 = /^speech-2\.6-(?:hd|turbo)$/i.test(model);
        let emotion;
        const words = mapVoiceDirections(original, (cue, offset, parenthetical) => {
            const name = cue.toLowerCase();
            if (parenthetical) return v28 && MINIMAX_SOUND.test(name) ? '(' + name + ')' : ' ';
            if (offset === 0 && (/^(happy|sad|angry|fearful|disgusted|surprised|calm)$/.test(name)
                || (name === 'fluent' && (v26 || v28)) || (name === 'whisper' && v26))) emotion = name;
            return ' ';
        });
        return { text: words.trim(), emotion };
    }
    if (family === 'elevenlabs' && /^eleven_v[34]/.test(model)) {
        const text = mapVoiceDirections(original, (cue, offset, parenthetical) => {
            if (parenthetical) return ' ';
            return /^(laughs|laughing|chuckles|sighs|whispers|whispering|whisper|softly|playfully|nervous|excited|worried|curious|frustrated|sorrowful|calm|mischievously|shouts|shouting|tired|clears throat|gasps|pause|short pause|long pause)$/i.test(cue)
                ? '[' + cue + ']' : ' ';
        });
        return { text: stripVoicePauses(text).trim() };
    }
    return { text: plainSpeech(original) };
}

// Split only transport requests. The transcript and total playback have no
// length or chunk-count limit. Do not divide a code point or an audio tag.
export function* voiceParts(text) {
    let part = '';
    for (const match of text.matchAll(/\[[^\[\]]*\]|<#[\d.]+#>|\([a-z-]{1,32}\)|[\s\S]/giu)) {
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
    key = String(key || '').trim().replace(/^Bearer\s+/i, '').trim();
    if (!key) throw new Error('本机没有这段语音，请在「API 设置 → 语音」填写自己的 API Key');
    if (/[^\x21-\x7e]/.test(key)) throw new Error('语音密钥里有空格、换行或其他异常字符，请重新粘贴纯密钥');
    let address;
    try { address = new URL(url); } catch { throw new Error('请填写有效的 API 地址'); }
    if ((address.protocol !== 'https:' && !(address.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(address.hostname)))
        || address.username || address.password || address.search || address.hash) {
        throw new Error('请使用 HTTPS 服务地址或本机地址');
    }
    const base = address.href.replace(/\/+$/, '').replace(/\/v1$/, '');
    const { model, text, voiceId, emotion } = request;
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key };
    if (family === 'minimax') {
        return { url: base.replace(/\/v1\/t2a_v2$/, '') + '/v1/t2a_v2', headers, body: {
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
    if (code === 'permission') return '当前账号没有访问这个语音资源的权限';
    if (status === 401) return '语音服务鉴权失败，请检查所选连接';
    if (status === 429) return '语音请求过于频繁，请稍后再试';
    return '语音请求失败（' + status + '），请检查模型和音色';
}

async function voiceConnectionError(url, signal) {
    if (signal?.aborted) {
        if (signal.reason?.name === 'TimeoutError') return new Error('语音合成超时，未自动重试。请稍后再播放');
        return signal.reason || new DOMException('Cancelled', 'AbortError');
    }
    if (globalThis.navigator?.onLine === false) return new Error('设备已离线，联网后才能合成新语音');
    // Probe only the selected official host, without any headers, credentials
    // or speech. Even a 404 on HEAD proves that this browser reached the host.
    const site = {
        'https://api.minimax.cn/v1/t2a_v2': 'MiniMax 中国站',
        'https://api.minimax.io/v1/t2a_v2': 'MiniMax 国际站',
    }[url];
    if (!site) return new Error('浏览器无法连接语音服务，请检查地址、网络和跨域权限');
    const probe = new AbortController();
    const timer = setTimeout(() => probe.abort(), 3500);
    try {
        await fetch(url, {
            method: 'HEAD', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
            signal: probe.signal,
        });
        return new Error(site + '可连接，但合成请求中断或被浏览器拦截。为避免重复计费，未自动重试');
    } catch {
        return new Error('当前浏览器连不上' + site + '，请检查网络、代理或网站拦截设置');
    } finally {
        clearTimeout(timer);
    }
}

export async function fetchVoiceAudio(options, text, emotion, signal) {
    const { family, model, connection } = options;
    if (connection !== 'custom') throw new Error('请先配置自定义语音连接和 API Key');
    if (!Object.hasOwn(voiceDefaults, family)) throw new Error('请选用 ElevenLabs 或 MiniMax 接口');
    if (!model) throw new Error('请选择语音模型');
    const voiceId = options.voiceId || voiceDefaults[family].id;
    const { url, headers, body } = directRequest({ ...options, text, voiceId, emotion });
    let response;
    try {
        response = await fetch(url, {
            method: 'POST', headers, body: JSON.stringify(body), signal,
            credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        });
    } catch {
        throw await voiceConnectionError(url, signal);
    }
    if (family === 'minimax') {
        // MiniMax reports business errors in the JSON body even on HTTP 200.
        // Never echo arbitrary provider messages (they may contain credentials).
        let result;
        try {
            result = await response.json();
        } catch (error) {
            if (!response.ok) throw new Error(audioError(response.status));
            if (error?.name === 'SyntaxError') throw new Error('MiniMax 返回格式异常，请检查服务地址和网络代理');
            throw await voiceConnectionError(url, signal);
        }
        const code = Number(result?.base_resp?.status_code);
        if (Number.isSafeInteger(code) && code !== 0) {
            const reason = {
                1002: '请求过于频繁，请稍后再试',
                1004: '鉴权失败，请检查密钥和账号权限',
                1008: '账号余额不足',
                1039: '请求过于频繁，请稍后再试',
                2013: '请求参数无效，请核对模型和音色',
                2049: '密钥无效，请核对密钥和「语音 → 高级设置」中的站点',
                2054: '当前账号找不到该音色，请在「更多」核对完整的 Voice ID',
            }[code] || '合成失败，请核对语音设置';
            throw new Error(`MiniMax（${code}）${reason}`);
        }
        if (!response.ok) throw new Error(audioError(response.status));
        const hex = result?.data?.audio;
        if (typeof hex !== 'string' || !hex.length || hex.length % 2 || /[^a-f0-9]/i.test(hex)) {
            throw new Error('MiniMax 未返回有效的 MP3 音频，请检查接口地址和返回格式');
        }
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        return new Blob([bytes], { type: 'audio/mpeg' });
    }
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        const code = data?.detail?.status === 'voice_not_found' ? 'unknown_voice' : data?.error;
        throw new Error(audioError(response.status, code));
    }
    const audio = await response.blob();
    if (!audio.size || !audio.type.startsWith('audio/')) throw new Error('没有收到可播放的音频');
    return audio;
}
