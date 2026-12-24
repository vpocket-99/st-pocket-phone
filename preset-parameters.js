// Only read control metadata from Tavern. None of these inputs have Tavern's
// ids, data-for hooks or event handlers, and values come from the phone record.
const unlocked = 2_000_000;
const controls = [
    ['max_context_unlocked','oai_max_context_unlocked','解锁上下文长度','check'],
    ['openai_max_context','openai_max_context','上下文长度（以词符数计）','range',512,unlocked,1],
    ['openai_max_tokens','openai_max_tokens','最大回复长度（以词符数计）','number',1,128000,1],
    ['n','n_openai','每次生成多个备选回复','number',1,null,1],
    ['openrouter_middleout','openrouter_middleout','中心向外算法','select'],
    ['stream_openai','stream_toggle','流式传输','check'],
    ['temperature','temp_openai','温度','range',0,2,0.01],
    ['frequency_penalty','freq_pen_openai','频率惩罚','range',-2,2,0.01],
    ['presence_penalty','pres_pen_openai','存在惩罚','range',-2,2,0.01],
    ['top_k','top_k_openai','Top K','range',0,500,1],
    ['top_p','top_p_openai','Top P','range',0,1,0.01],
    ['repetition_penalty','repetition_penalty_openai','重复惩罚','range',1,2,0.01],
    ['min_p','min_p_openai','Min P','range',0,1,0.001],
    ['top_a','top_a_openai','Top A','range',0,1,0.001],
    ['seed','seed_openai','种子','number',-1,2147483647,1],
    ['use_sysprompt','use_sysprompt','使用系统提示词','check'],
    ['enable_web_search','openai_enable_web_search','启用联网搜索','check'],
    ['function_calling','openai_function_calling','启用函数调用','check'],
    ['inline_image_quality','openai_inline_image_quality','图片画质','select'],
    ['request_images','openai_request_images','请求图片返回','check'],
    ['request_image_resolution','request_image_resolution','分辨率','select'],
    ['request_image_aspect_ratio','request_image_aspect_ratio','长宽比','select'],
    ['show_thoughts','openai_show_thoughts','请求思维链','check'],
    ['reasoning_effort','openai_reasoning_effort','推理强度','select'],
    ['verbosity','openai_verbosity','长度','select'],
];
const tips = {
    stream_openai:'随着回复的生成，逐词逐句地显示结果。关闭后，回复将在完成后一次性显示。',
    n:'小手机只显示第一条。多个备选回复可能分别计费。',
    seed:'设为 -1 时使用随机种子。',
};

// When Tavern itself is unlocked, its slider does not expose the locked limit.
export function contextLimit({source, model = '', modelLimit, nativeMax}, isUnlocked) {
    if (isUnlocked || source === 'custom') return unlocked;
    if (nativeMax && nativeMax < unlocked) return nativeMax;
    if (source === 'openai' || source === 'azure_openai') {
        if (/^gpt-5/.test(model)) return 400000;
        if (/gpt-4\.1/.test(model)) return 1000000;
        if (/^o[34]/.test(model)) return 200000;
        if (/^o1|gpt-audio|gpt-4(o|-turbo|-1106|-0125|-vision)/.test(model)) return 128000;
        if (/gpt-3\.5-turbo-(1106|16k)/.test(model)) return 16383;
        if (/gpt-4-32k|gpt-realtime/.test(model)) return 32767;
        if (/^gpt-4($|-0314|-0613)|^code-davinci-002$/.test(model)) return 8191;
        if (/^text-(curie|babbage|ada)-001$/.test(model)) return 2047;
        return 4095;
    }
    return modelLimit || (source === 'claude' ? 200000 : 128000);
}

export function parameterSpecs(connection, lookup) {
    const { source, direct } = connection;
    const specs = [];
    for (const [key,id,label,type,min,max,step] of controls) {
        const native = lookup(id);
        const sources = native?.closest('[data-source]')?.dataset.source?.split(',');
        // A direct compatible endpoint can accept additional samplers even
        // though Tavern's own Custom transport doesn't expose those inputs.
        const extra = sources && !sources.includes(source);
        if (extra && (!direct || key === 'use_sysprompt')) continue;
        if (key === 'openrouter_middleout' && (direct || source !== 'openrouter')) continue;
        const spec = { key, type, label, min, max, step, extra };
        if (type === 'select') {
            if (!native?.options) continue;
            spec.options = Array.from(native.options, o => [o.value, o.textContent.trim()]);
        } else if (native && !direct && type !== 'check') {
            for (const attr of ['min','max','step']) {
                if (native[attr] && Number.isFinite(Number(native[attr]))) spec[attr] = Number(native[attr]);
            }
        }
        specs.push(spec);
    }
    return specs;
}

export function bindParameters(panel, preset, connection, esc, save) {
    const lookup = id => document.getElementById(id);
    const specs = parameterSpecs(connection, lookup);
    const limit = flag => contextLimit({ ...connection,
        nativeMax: connection.sameModel ? Number(lookup('openai_max_context')?.max) : 0 }, flag);
    const summary = panel.querySelector('summary small');
    // Some legacy exports contain the live sampling keys as well. Use the
    // same precedence as Generation.values without rewriting untouched data.
    const aliases = Object.fromEntries(controls.filter(([key,id,,type]) =>
        type === 'range' && key !== id && Object.hasOwn(preset,id)).map(([key,id])=>[key,id]));
    const valueFor = key => preset[aliases[key] || key];
    function updateSummary() {
        summary.textContent = '温度 ' + (valueFor('temperature') ?? '默认') + ' · 回复 ' + (preset.openai_max_tokens ?? '默认');
    }
    updateSummary();
    const body = panel.querySelector('.pp-param-list');
    const render = ({ key, label, type, min, max, step, options }) => {
        const value = valueFor(key);
        const id = 'pp-param-' + key;
        const ref = 'id="'+id+'" data-param="'+key+'"';
        const tip = tips[key] ? '<small>'+tips[key]+'</small>' : '';
        const title = '<label for="'+id+'">'+label+'</label>';
        let field;
        if (type === 'check') {
            field = '<label><input type="checkbox" '+ref+' '+([true,1,'true'].includes(value)?'checked':'')+'>'+label+'</label>';
        } else if (type === 'select') {
            const current = String(value ?? '');
            if (!options.some(([v])=>v===current)) options.unshift([current,current || '默认']);
            field = title+'<select '+ref+'>'+options.map(([v,t])=>
                '<option value="'+esc(v)+'" '+(v===current?'selected':'')+'>'+esc(t)+'</option>').join('')+'</select>';
        } else {
            if (key === 'openai_max_context') max = limit(preset.max_context_unlocked);
            const attrs = ' min="'+min+'" '+(max == null ? '' : 'max="'+max+'" ')+'step="'+step+'"';
            const number = '<input type="number" '+ref+attrs+' value="'+esc(value ?? '')+'" placeholder="默认">';
            field = title + (type !== 'range' ? number :
                '<div class="pp-param-pair"><input type="range" aria-label="'+label+'" data-slider="'+key+'"'+attrs+
                ' value="'+esc(value ?? min)+'">'+number+'</div>');
        }
        return '<div class="pp-param pp-param-'+type+'">'+field+tip+'</div>';
    };
    const extras = specs.filter(spec=>spec.extra);
    body.innerHTML = specs.filter(spec=>!spec.extra).map(render).join('') + (extras.length ?
        '<details><summary>自定义接口附加参数</summary><div class="pp-param-list">'+extras.map(render).join('')+'</div></details>' : '');
    const numberFor = key => body.querySelector('[data-param="'+key+'"]');
    const rangeFor = key => body.querySelector('[data-slider="'+key+'"]');
    function progress(range) {
        const percent = (range.valueAsNumber - Number(range.min)) / (Number(range.max) - Number(range.min));
        range.style.setProperty('--pp-fill', (100 * percent) + '%');
    }
    body.querySelectorAll('[data-slider]').forEach(progress);
    body.oninput = ({target:el}) => {
        const slider = el.dataset.slider;
        if (slider) numberFor(slider).value = el.value;
        const range = slider ? el : rangeFor(el.dataset.param);
        if (!range || !el.value || !el.validity.valid) return;
        range.value = el.value;
        progress(range);
    };
    body.onchange = event => {
        event.stopPropagation();
        const key = event.target.dataset.slider || event.target.dataset.param;
        const el = numberFor(key);
        if (!el) return;
        if (!el.reportValidity()) {
            el.value = valueFor(key) ?? '';
            const range = rangeFor(key);
            if (range) { range.value = el.value || range.min; progress(range); }
            return;
        }
        if (key === 'max_context_unlocked') {
            const max = limit(el.checked);
            const number = numberFor('openai_max_context');
            const range = rangeFor('openai_max_context');
            if (number.valueAsNumber > max) {
                if (!window.confirm('关闭解锁后，上下文长度将缩短到 '+max+' 词符，确认修改当前小手机预设？')) {
                    el.checked = true;
                    return;
                }
                number.value = max;
                preset.openai_max_context = max;
            }
            number.max = range.max = max;
            range.value = number.value || number.min;
            progress(range);
        }
        if (el.type === 'checkbox') preset[key] = el.checked;
        else if (el.type === 'number' && !el.value) {
            delete preset[key];
            const range = rangeFor(key);
            if (range) { range.value = range.min; progress(range); }
        } else preset[key] = el.type === 'number' ? el.valueAsNumber : el.value;
        if (aliases[key]) delete preset[aliases[key]];
        delete aliases[key];
        updateSummary();
        save();
    };
}
