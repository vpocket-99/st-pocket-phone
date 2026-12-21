import { mapVoiceDirections, plainSpeech, splitTranslation, stripVoicePauses } from './conversation.js';

export const voiceDefaults = {
    openai: { name: 'alloy', id: 'alloy' },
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
    // A compatible gateway may prefix the provider and use dashed model IDs.
    model = String(model || '').split('/').at(-1).replace(/^eleven-/i, 'eleven_');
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

function voiceAddress(url) {
    let address;
    try { address = new URL(url); } catch { throw new Error('请填写有效的 API 地址'); }
    if ((address.protocol !== 'https:' && !(address.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(address.hostname)))
        || address.username || address.password || address.search || address.hash) {
        throw new Error('请使用 HTTPS 服务地址或本机地址');
    }
    return address.href.replace(/\/+$/, '');
}

// Accept the API base or a pasted endpoint, keeping a gateway's path prefix.
export function voiceApiBase(url) {
    const address = voiceAddress(url);
    const base = address.replace(/\/(?:audio\/speech|chat\/completions|models)$/, '');
    return base !== address || base.endsWith('/v1') ? base : base + '/v1';
}

function voiceToken(value, requiresKey) {
    const key = String(value || '').trim().replace(/^Bearer\s+/i, '').trim();
    if (!key && requiresKey === true) {
        throw new Error('此浏览器没有这条连接的语音密钥，请在「API 设置 → 语音」重新填写 API Key 并保存');
    }
    if (/[^\x21-\x7e]/.test(key)) throw new Error('语音密钥里有空格、换行或其他异常字符，请重新粘贴纯密钥');
    return key;
}

export function compatibleVoice(model, suggested) {
    if (suggested) return suggested;
    if (/^elevenlabs\//i.test(model)) return 'george';
    if (/^minimax\/speech-/i.test(model)) return voiceDefaults.minimax.id;
    return voiceDefaults.openai.id;
}

// A browser may hide an HTTP error if the gateway omits CORS headers on
// rejected requests. Only report the credential state we actually observed.
function unreadableVoiceResponse(action, hasKey) {
    if (globalThis.navigator?.onLine === false) return new Error('设备已离线，请联网后重试');
    if (!hasKey) return new Error('浏览器未能读取' + action + '结果。本次请求未带密钥，请在此设备填写语音 API Key。免密服务请检查地址、网络和跨域设置。');
    return new Error('浏览器未能读取' + action + '结果。已填写密钥，跨域预检失败时正式请求可能未发出。请核对网络和服务端是否允许此酒馆来源跨域访问。');
}

const speechPlugin = '/api/plugins/pocket-phone-speech';
const pluginMissing = '当前酒馆未提供可用的语音转发。可切回浏览器直连支持跨域的语音地址';

// Discover the administrator's single configured host without transmitting
// the voice key. Only an explicit user action switches the request path.
export async function voicePluginOrigin(signal) {
    let res;
    try {
        res = await fetch(speechPlugin + '/status', {
            signal, redirect: 'error', credentials: 'same-origin', cache: 'no-store',
        });
    } catch { throw new Error('没有收到当前酒馆的转发状态响应，请检查酒馆连接'); }
    if (res.status === 404) throw new Error('当前酒馆没有注册语音转发接口（HTTP 404）');
    if (res.status === 401 || res.status === 403) throw new Error('当前酒馆拒绝读取转发状态（HTTP ' + res.status + '）');
    if (res.status === 503) throw new Error('当前酒馆的转发模块尚未就绪（HTTP 503）');
    const data = res.ok && await res.json().catch(() => null);
    if (data?.version !== 1 || !/^https:\/\//.test(data.origin) || new URL(data.origin).origin !== data.origin) {
        throw new Error(pluginMissing);
    }
    return data.origin;
}

async function viaVoicePlugin(url, token, body, signal, headers) {
    if (!token) throw new Error('请先填写当前中转的语音 API Key');
    let response;
    try {
        response = await fetch(speechPlugin + '/request', {
            method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal,
            headers: { ...headers, 'Content-Type': 'application/json', 'X-Pocket-Voice-Key': token },
            body: JSON.stringify({ url, body }),
        });
    } catch {
        if (signal?.aborted) throw signal.reason;
        throw new Error('连接酒馆语音插件失败，请检查酒馆网络。未自动重试');
    }
    if (response.headers.get('X-Pocket-Speech') !== '1') throw new Error(pluginMissing);
    if (response.status === 403) {
        const data = await response.clone().json().catch(() => null);
        if (data?.error === 'address_mismatch') throw new Error('当前地址与酒馆语音插件配置不符，请重新选择「通过酒馆转发」');
    }
    if (response.status === 502 || response.status === 504) throw new Error('酒馆语音插件未能取得有效响应，请检查中转服务。未自动重试');
    return response;
}

function elevenAuth(base, key) {
    return base.endsWith('/elevenlabs') ? { Authorization: 'Bearer ' + key } : { 'xi-api-key': key };
}

export async function checkElevenVoices(url, key, signal, relayHeaders) {
    const token = voiceToken(key, true);
    const endpoint = voiceAddress(url).replace(/\/v[12]$/, '') + '/v2/voices?page_size=10';
    let res;
    if (relayHeaders) res = await viaVoicePlugin(endpoint, token, undefined, signal, relayHeaders);
    else {
        try {
            res = await fetch(endpoint, {
                headers: elevenAuth(voiceAddress(url).replace(/\/v[12]$/, ''), token), signal, credentials: 'omit', redirect: 'error',
                cache: 'no-store', referrerPolicy: 'no-referrer',
            });
        } catch {
            if (signal?.aborted) throw signal.reason;
            throw new Error('音色查询没有收到浏览器可读的响应。请核对网络，以及该地址是否允许当前酒馆跨域访问');
        }
    }
    if (!res.ok) throw new Error(`音色查询失败（HTTP ${res.status}），请检查地址、密钥和音色读取权限`);
    const data = await res.json().catch(() => null);
    const count = relayHeaders ? data?.count : Array.isArray(data?.voices) ? data.voices.length : null;
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('音色查询未返回有效列表');
    return count;
}

export async function fetchVoiceModels(url, key, signal, defaultVoices, requiresKey, relayHeaders) {
    const base = voiceApiBase(url);
    // OpenRouter's unfiltered catalog omits speech synthesis models.
    const endpoint = new URL(base + '/models');
    if (endpoint.hostname === 'openrouter.ai' || /\/openrouter\//i.test(endpoint.pathname)) {
        endpoint.searchParams.set('output_modalities', 'speech');
    }
    const token = voiceToken(key, requiresKey);
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    let res;
    if (relayHeaders) res = await viaVoicePlugin(endpoint.href, token, undefined, signal, relayHeaders);
    else try {
        res = await fetch(endpoint.href, {
            method: 'GET', headers, signal, cache: 'no-store',
            credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        });
    } catch {
        if (signal?.aborted) throw signal.reason;
        throw unreadableVoiceResponse('模型列表', Boolean(token));
    }
    if (res.status === 401 || res.status === 403) {
        const hint = token ? '请检查密钥和访问权限' : '本次未带密钥，请在此设备填写 API Key 并检查权限';
        throw new Error(`模型列表鉴权失败（HTTP ${res.status}），${hint}`);
    }
    if (res.status === 404 || res.status === 405) throw new Error(`模型列表不可用（HTTP ${res.status}），请核对地址或手动填写模型 ID 后试听`);
    if (!res.ok) throw new Error(`模型列表请求失败（HTTP ${res.status}），请稍后重试或手动填写模型 ID`);
    const data = await res.json().catch(() => null);
    const list = Array.isArray(data) ? data : data?.data ?? data?.models;
    const ids = new Set();
    if (Array.isArray(list) && !data?.error) for (const item of list) {
        const raw = typeof item === 'string' ? item : item?.id || item?.model_id || item?.name;
        const id = typeof raw === 'string' && raw.trim();
        if (!id || id === '__manual__') continue;
        ids.add(id);
        const first = Array.isArray(item.supported_voices) && item.supported_voices[0];
        if (typeof first === 'string' && first.trim() && first.length <= 150 && !/[\x00-\x1f]/.test(first)) {
            defaultVoices?.set(id, first.trim());
        }
    }
    if (!ids.size) throw new Error('接口已响应，但没有可读的模型列表。请核对地址或手动填写模型 ID 后试听');
    // Keep unknown IDs selectable. Many gateways list chat and voice together.
    const speech = id => /tts|speech|voice|audio|语音/i.test(id);
    return [...ids].sort((a, b) => Number(speech(b)) - Number(speech(a)));
}

function directRequest({ family, url, key, ...request }) {
    key = voiceToken(key, request.requiresKey);
    if (!key && family !== 'openai') throw new Error('本机没有这段语音，请在「API 设置 → 语音」填写自己的 API Key');
    const { model, text, voiceId, emotion } = request;
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    if (family === 'openai') {
        return { url: voiceApiBase(url) + '/audio/speech', headers,
            body: { model, input: text, voice: voiceId, response_format: 'mp3' } };
    }
    const base = voiceAddress(url).replace(/\/v1$/, '');
    if (family === 'minimax') {
        return { url: base.replace(/\/v1\/t2a_v2$/, '') + '/v1/t2a_v2', headers, body: {
            model, text, stream: false, output_format: 'hex',
            voice_setting: { voice_id: voiceId, emotion }, audio_setting: { format: 'mp3' },
        } };
    }
    if (!/^[a-zA-Z0-9_-]+$/.test(voiceId)) throw new Error('请检查 ElevenLabs 的 Voice ID');
    return {
        url: base.replace(/\/v2$/, '') + '/v1/text-to-speech/' + voiceId + '/stream'
            + (base.endsWith('/elevenlabs') || request.relayHeaders ? '?output_format=mp3_44100_128' : ''),
        headers: { 'Content-Type': 'application/json', ...elevenAuth(base.replace(/\/v2$/, ''), key) },
        body: { model_id: model, text },
    };
}

function audioError(status, code) {
    if (code === 'unknown_voice') return '此账号无法使用该音色，请检查 Voice ID 或留空试用默认音色';
    if (code === 'invalid_voice_request') return '请检查模型和 Voice ID';
    if (code === 'permission') return '当前账号没有访问这个语音资源的权限';
    if (status === 401 || status === 403) return `语音合成鉴权失败（HTTP ${status}），请检查本机密钥和模型权限`;
    if (status === 404) return '语音合成请求返回 HTTP 404，请核对接口地址、模型和音色';
    if (status === 429) return '语音请求过于频繁（HTTP 429），请稍后再试';
    return '语音请求失败（' + status + '），请检查模型和音色';
}

async function voiceConnectionError(url, signal, compatibleKey) {
    if (signal?.aborted) {
        if (signal.reason?.name === 'TimeoutError') return new Error('语音合成超时，未自动重试。请稍后再播放');
        return signal.reason || new DOMException('Cancelled', 'AbortError');
    }
    if (globalThis.navigator?.onLine === false) return new Error('设备已离线，联网后才能合成新语音');
    if (compatibleKey !== undefined) return unreadableVoiceResponse('语音合成', compatibleKey);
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
    if (connection !== 'custom') throw new Error('请先在「API 设置 → 语音」选择服务商，按需填写 API Key 并保存');
    if (!Object.hasOwn(voiceDefaults, family)) throw new Error('请选择支持的语音接口格式');
    if (!model) throw new Error('请选择语音模型');
    const voiceId = options.voiceId || (family === 'openai' ? compatibleVoice(model, options.defaultVoice) : voiceDefaults[family].id);
    const { url, headers, body } = directRequest({ ...options, text, voiceId, emotion });
    let response;
    if (options.relayHeaders) {
        response = await viaVoicePlugin(url, voiceToken(options.key, true), body, signal, options.relayHeaders);
    } else try {
        response = await fetch(url, {
            method: 'POST', headers, body: JSON.stringify(body), signal,
            credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        });
    } catch {
        throw await voiceConnectionError(url, signal, family === 'openai' ? Boolean(headers.Authorization) : undefined);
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
    if (family === 'openai' && audio.size && audio.type === 'application/octet-stream') {
        return audio.slice(0, audio.size, 'audio/mpeg');
    }
    if (!audio.size || !audio.type.startsWith('audio/')) throw new Error('没有收到可播放的音频');
    return audio;
}
