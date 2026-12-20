// The host uses different names in a live preset and in exported JSON.
// Never spread a whole preset into a request (it can contain proxy credentials).
const toggle = { true: '开启', false: '关闭' };
const levels = { auto: '自动', low: '低', medium: '中', high: '高' };
export const fields = [
    { key: 'temperature', common: true, live: 'temp_openai', label: '温度' },
    { key: 'reasoning_effort', common: true, label: '思考强度', options: { auto: '自动', min: '最低', low: '低', medium: '中', high: '高', max: '最高' } },
    { key: 'max_tokens', common: true, live: 'openai_max_tokens', label: '最大回复长度', integer: true, min: 1 },
    { key: 'stream', common: true, live: 'stream_openai', label: '流式输出', options: toggle },
    { key: 'top_p', live: 'top_p_openai', label: 'Top P' },
    { key: 'top_k', live: 'top_k_openai', label: 'Top K', integer: true },
    { key: 'top_a', live: 'top_a_openai', label: 'Top A' },
    { key: 'min_p', live: 'min_p_openai', label: 'Min P' },
    { key: 'frequency_penalty', live: 'freq_pen_openai', label: '频率惩罚' },
    { key: 'presence_penalty', live: 'pres_pen_openai', label: '存在惩罚' },
    { key: 'repetition_penalty', live: 'repetition_penalty_openai', label: '重复惩罚' },
    { key: 'seed', label: '随机种子', integer: true },
    { key: 'n', label: '候选数量', integer: true, min: 1 },
    { key: 'verbosity', label: '回答详略', options: levels },
    { key: 'include_reasoning', live: 'show_thoughts', label: '显示思考', options: toggle },
    { key: 'enable_web_search', label: '联网搜索', options: toggle },
    { key: 'request_images', label: '请求生成图片', options: toggle },
    { key: 'request_image_aspect_ratio', label: '生图比例', text: true },
    { key: 'request_image_resolution', label: '生图分辨率', text: true },
];

function normalize(field, value) {
    if (typeof value === 'string') value = value.trim();
    if (value === '' || value == null) return;
    if (field.options === toggle) {
        if ([true, 'true', 1, '1'].includes(value)) return true;
        if ([false, 'false', 0, '0'].includes(value)) return false;
        return;
    }
    if (field.options || field.text) {
        if (typeof value === 'string') return value;
        return;
    }
    if (typeof value !== 'number' && typeof value !== 'string') return;
    const n = Number(value);
    if (!Number.isFinite(n) || (field.integer && !Number.isSafeInteger(n)) || (field.min != null && n < field.min)) return;
    return n;
}

export function values(settings = {}) {
    const result = {};
    for (const field of fields) {
        const { key, live } = field;
        const value = normalize(field, live && Object.hasOwn(settings, live) ? settings[live] : settings[key]);
        if (value !== undefined) result[key] = value;
    }
    return result;
}

// Store only explicit changes. The rest is resolved anew on every compression.
export function withOverrides(settings, overrides) {
    const result = { ...settings };
    const edits = values(overrides || {});
    for (const { key, live } of fields) {
        if (Object.hasOwn(edits, key)) result[live || key] = edits[key];
    }
    return result;
}

export function customParameters(settings, native, url) {
    const params = values(settings);
    // These are Tavern's "automatic" sentinels, not literal API settings.
    if (params.seed === -1) delete params.seed;
    if (params.reasoning_effort === 'auto') delete params.reasoning_effort;
    if (params.verbosity === 'auto') delete params.verbosity;
    for (const key of ['stop','logit_bias','logprobs','top_logprobs','tools','tool_choice','response_format']) {
        const value = native[key] ?? settings[key];
        if (value != null) params[key] = value;
    }
    if (typeof params.logprobs === 'number' && params.logprobs > 0) {
        params.top_logprobs = params.logprobs;
        params.logprobs = true;
    }
    const endpoint = new URL(url);
    if (endpoint.hostname === 'openrouter.ai' || /\/openrouter\//i.test(endpoint.pathname)) {
        const { reasoning_effort, include_reasoning, enable_web_search, request_images,
            request_image_aspect_ratio, request_image_resolution, ...rest } = params;
        const reasoning = {};
        if (reasoning_effort) reasoning.effort = reasoning_effort === 'min' ? 'minimal' : reasoning_effort;
        if (include_reasoning !== undefined) reasoning.exclude = !include_reasoning;
        if (Object.keys(reasoning).length) rest.reasoning = reasoning;
        if (enable_web_search) rest.plugins = [{ id: 'web' }];
        if (request_images) {
            rest.modalities = ['text', 'image'];
            const image = {};
            if (request_image_aspect_ratio) image.aspect_ratio = request_image_aspect_ratio;
            if (request_image_resolution) image.image_size = request_image_resolution;
            if (Object.keys(image).length) rest.image_config = image;
        }
        return rest;
    }
    return params;
}
