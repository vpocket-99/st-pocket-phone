// Offline tests. Use a synthetic character and the shipped Chat Completion preset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as rules from '../conversation.js';
import * as stickers from '../stickers.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const name = '口袋小手机预设-v1';
const preset = JSON.parse(readFileSync(new URL('../预设/' + name + '.json', import.meta.url)));

const v11 = JSON.parse(readFileSync(new URL('../预设/口袋小手机预设-v1.1.json', import.meta.url)));

function setup(old = {}, selectedPreset = preset, orderId = 100001, host = {}) {
    const macros = {};
    const cfg = structuredClone(selectedPreset);
    const pm = {
        activeCharacter: {id: orderId},
        getPromptOrderForCharacter({id}) { return cfg.prompt_order.find(g => g.character_id === id).order; },
    };
    const context = {
        name1: '用户甲', characterId: 0, characters: [{name:'甲',avatar:'a.png'}, {name:'乙',avatar:'b.png'}],
        getCurrentChatId: () => 'thread', chatCompletionSettings: cfg,
        registerMacro: (key, fn) => macros[key] = fn,
        getPresetManager: () => ({getSelectedPresetName: () => name, findPreset: n => n === name ? 0 : undefined}),
    };
    const deps = {
        ...rules, ...stickers, document: {addEventListener(){}}, window: {addEventListener(){}},
        getStringHash: text => text === preset.prompts.find(p=>p.identifier==='sms_voice').content ? 8722645537026525 : 0,
        user_avatar:'', power_user:{}, getContext:()=>context, extension_settings:{'st-pocket-phone':{phonePresetName:name, ...old}},
        saveSettingsDebounced(){}, saveSettings(){}, promptManager:pm, ...host,
    };
    const api = new Function(...Object.keys(deps), source.slice(source.indexOf('const MODULE_NAME'),source.indexOf('jQuery(async () => {'))+`
        phoneSessionActive=true;
        registerPhoneMacros();
        return {loadBundle:value=>{bundledPhonePreset=value;},getSmsHistoryCount, setCharPhoneLanguage, getLanguageMacroValue, syncPhonePresetEntries, ensurePhonePresetForGenerate, ensureDefaultPreset,
          phoneDataForTurn, withPhoneTurnData, formatPhoneThreadPlainTranscript, buildMemoryCompressAsk,
          setPhoneMemorySummary, getPhoneMemorySummary, thread:activeThread, settings:getSettings()};
    `)(...Object.values(deps));
    const order=pm.getPromptOrderForCharacter(pm.activeCharacter);
    const render=()=>order.filter(e=>e.enabled).map(e=>cfg.prompts.find(p=>p.identifier===e.identifier)?.content || '')
        .join('\n').replace(/{{(\w+)}}/g,(_,key)=>macros[key]?.() ?? '');
    return {...api, cfg, macros, context, render, order};
}

test('v1 delivers one copy of every phone field and no forced plugin instructions', async ()=>{
    const p=setup({phonePresetName:name});
    assert.equal(p.settings.phonePresetName,name);
    const ids=p.cfg.prompts.map(e=>e.identifier);
    assert.equal(ids.length,new Set(ids).size);
    for(const group of p.cfg.prompt_order)assert.deepEqual(group.order.map(e=>e.identifier),ids);
    assert(!ids.some(id=>['pp_phone_voice','pp_phone_format','pp_phone_style'].includes(id)));
    assert.doesNotMatch(source,/MEDIA_INSTRUCTIONS|buildPhoneTaskPrompt|quiet_prompt:|DEFAULT_PHONE_FORMAT_PROMPT|patchPromptManagerSaveHook/);
    p.thread.push({role:'char',text:'一条历史'});
    p.setPhoneMemorySummary('一次记忆');
    const data=p.phoneDataForTurn('用户甲回复「早呀」：早上好',1);
    const text=await p.withPhoneTurnData(data,p.render);
    for(const value of [data.phoneInput,data.phoneHistory,data.phoneMemory])assert.equal(text.split(value).length,2);
    assert.doesNotMatch(text,/小手机短信任务|<i18n>|<sticker>|Language: English/);
    assert.equal(p.macros.phoneInput(),'');
});

test('history count excludes this turn and meta messages, supports zero, and never crops compression input',()=>{
    const p=setup();
    for(let i=1;i<=65;i++)p.thread.push({role:i%2?'user':'char',text:'历史-'+i+'号'});
    p.thread.push({role:'meta',text:'系统错误'},{role:'user',text:'新消息'});
    const data=()=>p.phoneDataForTurn('新消息',66);
    assert.equal(data().phoneHistory.split('\n').length,50);
    assert.match(data().phoneHistory,/^甲: 历史-16号/);
    assert.doesNotMatch(data().phoneHistory,/新消息|系统错误/);
    p.settings.smsHistoryCount=2;
    assert.equal(data().phoneHistory,'甲: 历史-64号\n用户甲: 历史-65号');
    p.settings.smsHistoryCount=0;
    assert.equal(data().phoneHistory,'');
    assert.equal(data().phoneInput,'新消息');
    for(const n of [-1,'','1.5','x',null])assert.equal(p.getSmsHistoryCount(n),50);
    const ask=p.buildMemoryCompressAsk(p.formatPhoneThreadPlainTranscript(),'旧记忆原文');
    assert.match(ask,/用户甲 与 甲/);
    assert.match(ask,/旧记忆原文[\s\S]*历史-1号[\s\S]*历史-65号[\s\S]*新消息/);
    assert.doesNotMatch(ask,/系统错误|金星网络|{{phone|<msg>/);
    assert.equal(p.thread.length,67);
});

test('translation follows the selected character and editable preset, including a custom language',async ()=>{
    const p=setup();
    const entry=p.order.find(item=>item.identifier==='pp_phone_multilang');
    const prompt=p.cfg.prompts.find(item=>item.identifier===entry.identifier);
    prompt.content+='测试原文不覆盖';
    p.setCharPhoneLanguage('custom','char:a.png',' 外星语 ');
    p.syncPhonePresetEntries();
    assert(entry.enabled);
    assert.equal(p.macros.Language(),'外星语');
    assert.match(p.render(),/外星语[\s\S]*<i18n>[\s\S]*测试原文不覆盖/);
    p.context.characterId=1;
    p.syncPhonePresetEntries();
    assert(!entry.enabled);
    assert.equal(p.macros.Language(),'');
    assert.doesNotMatch(p.render(),/外星语|<i18n>|测试原文不覆盖/);
    for(const id of ['en','ja','ko','ru','yue','fr','de','es']) {
        p.setCharPhoneLanguage(id);
        p.syncPhonePresetEntries();
        assert(entry.enabled && p.macros.Language() && p.render().includes(p.macros.Language()));
    }
    p.setCharPhoneLanguage('');
    p.syncPhonePresetEntries();
    assert(!entry.enabled);
    p.context.characterId=0;
    p.syncPhonePresetEntries();
    assert(entry.enabled && p.macros.Language()==='外星语');
    await assert.rejects(p.withPhoneTurnData({phoneInput:'draft'},()=>{throw new Error('cancel');}));
    assert.equal(p.macros.phoneInput(),'');
});

test('old custom memory template stays editable and chat data cannot expand new placeholders',()=>{
    const p=setup({memorySummaryPrompt:'自定义规则'});
    assert.equal(p.settings.memorySummaryPrompt,'自定义规则\n\n{{phoneMemory}}\n\n{{phoneHistory}}');
    assert.equal(p.buildMemoryCompressAsk('短信内容 {{phoneMemory}}','原摘要'),'自定义规则\n\n原摘要\n\n短信内容 {{phoneMemory}}');
    p.setPhoneMemorySummary('第一段');
    p.context.getCurrentChatId=()=> 'other thread';
    assert.equal(p.getPhoneMemorySummary(),'');
});

test('phoneStickers is opt-in and only exposes enabled meanings during the phone turn', async () => {
    const p = setup();
    assert.equal(p.phoneDataForTurn('hi',0).phoneStickers,'');
    const url = 'https://example.org/image.gif';
    p.settings.stickerPacks = [
        { name:'猫', items:[{meaning:'偷看',url},{meaning:'比心',url}] },
        { name:'狗', items:[{meaning:'发呆',url}] },
    ];
    p.settings.characterOverrides['char:a.png'] = {disabledStickerPacks:['狗']};
    p.thread.push({role:'sticker',text:'偷看',stickerUrl:url});
    const data = p.phoneDataForTurn('hi',1);
    assert.equal(data.phoneHistory, '甲: [表情] 偷看');
    assert.equal(p.formatPhoneThreadPlainTranscript(),data.phoneHistory);
    assert.equal(data.phoneStickers,'偷看\n比心');
    assert.doesNotMatch(JSON.stringify(data), /example\.org|猫|狗|发呆/);
    assert.doesNotMatch(await p.withPhoneTurnData(data,p.render),/偷看\n比心/);
    const prompt=p.cfg.prompts.find(item=>item.content?.includes('{{phoneInput}}'));
    prompt.content+='\n{{phoneStickers}}';
    assert.match(await p.withPhoneTurnData(data,p.render),/偷看\n比心/);
    assert.equal(p.macros.phoneStickers(),'');
    p.context.characterId = 1;
    assert.equal(p.phoneDataForTurn('hi',0).phoneStickers,'偷看\n比心\n发呆');
    p.settings.characterOverrides['char:b.png'] = {disabledStickerPacks:['猫']};
    assert.equal(p.phoneDataForTurn('hi',0).phoneStickers,'发呆');
    p.context.characterId = 0;
    p.context.getCurrentChatId = () => 'second-thread';
    assert.equal(p.phoneDataForTurn('hi',0).phoneStickers,'偷看\n比心');
    const restored = setup(structuredClone(p.settings));
    assert.equal(restored.phoneDataForTurn('hi',0).phoneStickers,'偷看\n比心');
    restored.context.characterId=1;
    assert.equal(restored.phoneDataForTurn('hi',0).phoneStickers,'发呆');
});

test('v1.1 labels each entry and keeps sticker rules just before the main chat history', () => {
    const names = v11.prompts.map(p => p.name);
    assert.equal(new Set(names).size, names.length);
    for (const name of names) assert.match(name, /^\p{Extended_Pictographic}\uFE0F? .+/u);
    const ids = v11.prompts.map(p => p.identifier);
    const start = ids.indexOf('pp_phone_stickers');
    assert.deepEqual(ids.slice(start, start + 4),
        ['pp_phone_stickers', 'sms_summary', 'chatHistory', 'sms_history_end']);
    const expected = ids.filter(id => id !== 'sms_thinking_rules');
    expected.splice(expected.indexOf('sms_check_format'), 0, 'sms_thinking_rules');
    for (const group of v11.prompt_order) {
        assert.deepEqual(group.order.map(e => e.identifier), expected);
    }
});

test('v1.1 keeps memory and recent SMS once after the main chat without separate rows', async () => {
    const removed = ['sms_pinned_memory', 'sms_memory', 'sms_history', 'sms_wording_limits'];
    assert.ok(!v11.prompts.some(e => removed.includes(e.identifier)));
    for (const group of [100000, 100001]) {
        const p = setup({}, v11, group);
        assert.ok(!p.order.some(e => removed.includes(e.identifier)));
        p.thread.push({role:'char', text:'上周的短信'}, {role:'user', text:'刚发的短信'});
        p.setPhoneMemorySummary('已约在北门');
        const input = rules.messageContent({role:'user', quote:{user:'甲', text:'几点？'}, text:'六点'});
        const assemble = () => p.withPhoneTurnData(p.phoneDataForTurn(input, 1), p.render);
        const text = await assemble();
        for (const value of ['上周的短信', '已约在北门', '甲回复「几点？」：六点']) {
            assert.equal(text.split(value).length, 2);
        }
        assert.match(text, /<\/ChatHistory>[\s\S]*已约在北门[\s\S]*上周的短信[\s\S]*<UserInput>/);
        assert.doesNotMatch(text, /刚发的短信|sms_pinned_memory|用词限制|语言和口吻看原文|编号只表示先后/);
        p.settings.smsHistoryCount = 0;
        const withoutHistory = await assemble();
        assert.doesNotMatch(withoutHistory, /上周的短信/);
        assert.match(withoutHistory, /已约在北门/);
        assert.ok(withoutHistory.includes(input));
    }
});

test('v1.1 introduces Venus before four checks with one shared wrapper in both orders', () => {
    const start = v11.prompts.find(entry => entry.identifier === 'sms_thinking_rules');
    assert.equal(start.name, '⚡ 思维链开始');
    assert.equal(start.role, 'system');
    assert.match(start.content, /<thinking>我是 Venus，我将按照……<\/thinking>/);
    const checks = ['sms_check_format', 'sms_check_character', 'sms_check_wording', 'sms_check_language'];
    const headings = ['［格式与媒体］', '［人设与分寸］', '［套话筛查］', '［原文与翻译］'];
    for (const group of [100000, 100001]) {
        const p = setup({}, v11, group);
        const active = p.order.filter(e => e.enabled).map(e => e.identifier);
        assert.deepEqual(active.slice(-5), ['sms_thinking_rules', ...checks]);
        const text = p.render();
        assert.deepEqual(text.match(/<\/?思维引导>/g), ['<思维引导>', '</思维引导>']);
        const [before, body] = text.split('<思维引导>');
        assert.ok(before.trimEnd().endsWith(start.content.trimEnd()));
        assert.match(before, /下面是你需要思考的具体问题/);
        assert.match(body, /原语种的说法与翻译腔/);
        assert.ok(body.trimEnd().endsWith('</思维引导>'));
        assert.deepEqual(body.match(/^［.+］$/gm), headings);
        assert.equal(body.match(/^- /gm).length, 7);
        assert.doesNotMatch(body, /或者太少|设计回答|正式翻译/);
    }
});

test('v1.1 uses the character card for text style and treats emoji as optional', () => {
    const contents = Object.fromEntries(v11.prompts.map(p => [p.identifier, p.content]));
    assert.match(contents.sms_style, /角色卡.*性格.*身份/);
    assert.doesNotMatch(contents.sms_style, /从最近短信里看|没有记录就参考|Emoji 沿用本人的习惯/);
    assert.match(contents.sms_format, /<msg>短信内容<\/msg>，可含 Emoji。并非所有角色都会使用 Emoji。.*性格/);
    assert.match(contents.sms_no_cliches, /同一个 Emoji.*角色卡或长期记忆/);
    assert.match(contents.sms_history_end, /理解历史消息时以原文为准。回复的口吻仍按角色卡/);
});

test('v1.1 sticker instructions follow available packs per character, independent of translation', async () => {
    const id = 'pp_phone_stickers';
    const url = 'https://example.org/sticker.gif';
    for (const group of [100000,100001]) {
        const p = setup({}, v11, group);
        const {order, settings, context} = p;
        const slot = order.find(e => e.identifier === id);
        const prompt = p.cfg.prompts.find(e => e.identifier === id);
        const assemble = (data = p.phoneDataForTurn('问候', 0)) => p.withPhoneTurnData(data, () => {
            p.ensurePhonePresetForGenerate();
            return p.render();
        });
        assert.equal(p.cfg.prompts.filter(e => e.content?.includes('{{phoneStickers}}')).length, 1);
        assert.equal(order.filter(e=>e.enabled).at(-1).identifier, 'sms_check_language');
        assert.equal(slot.enabled, false);
        slot.enabled = true; // stale persisted preset switch
        assert.doesNotMatch(await assemble(),/可用表情|<表情>|表情包 ·/);
        assert.equal(slot.enabled,false);
        settings.stickerPacks = [{name:'空包',items:[]}];
        assert.doesNotMatch(await assemble(), /<表情>/);
        settings.stickerPacks = [
            {name:'包一', items:[{meaning:'偷看',url},{meaning:'比心',url}]},
            {name:'包二', items:[{meaning:'发呆',url},{meaning:'比心',url}]},
        ];
        prompt.content+='\n我的自定义表情规则';
        p.syncPhonePresetEntries({render:true});
        assert.equal(slot.enabled, true);
        let text=await assemble();
        assert.match(text,/<可用表情>\n偷看\n比心\n发呆\n<\/可用表情>/);
        assert.equal(text.split('我的自定义表情规则').length,2);
        assert.doesNotMatch(text,/包一|包二|example\.org|<i18n>|getvar::sms_sticker_catalog/);
        assert(text.indexOf('</可用表情>') < text.indexOf('<ChatHistory>'));
        assert(text.indexOf('</ChatHistory>') < text.indexOf('<UserInput>'));
        const char = settings.characterOverrides['char:a.png'] = {};
        stickers.setStickerPackEnabled(char,'包一',false);
        p.setCharPhoneLanguage('en','char:a.png');
        const data = p.phoneDataForTurn('早',0);
        text = await assemble(data);
        assert.match(text,/<可用表情>\n发呆\n比心\n<\/可用表情>/);
        assert.match(text,/<i18n>/);
        stickers.setStickerPackEnabled(char,'包二',false);
        p.syncPhonePresetEntries();
        assert.equal(slot.enabled,false);
        text = await assemble();
        assert.doesNotMatch(text,/表情规则|<表情>|可用表情/);
        assert.match(text,/<i18n>/);
        // The snapshot and the catalog exposed to an already assembled turn stay paired.
        assert.match(await assemble(data),/发呆\n比心/);
        assert.doesNotMatch(await assemble(),/可用表情/);
        assert.equal(p.macros.phoneStickers(),'');
        context.characterId=1;
        p.syncPhonePresetEntries();
        assert.equal(slot.enabled,true);
        assert.match(await assemble(),/偷看\n比心\n发呆/);
        stickers.removeStickerPack(settings,'包一');
        stickers.removeStickerPack(settings,'包二');
        p.syncPhonePresetEntries();
        assert.equal(slot.enabled,false);
        assert.doesNotMatch(await assemble(),/<表情>|可用表情/);
        assert(prompt.content.endsWith('我的自定义表情规则'));
    }
});

test('the sticker switch leaves legacy placeholders and the main chat preset alone', () => {
    const settings = {stickerPacks:stickers.parseStickerImport('比心 https://example.org/heart.png')};
    const legacy=setup(structuredClone(settings));
    legacy.syncPhonePresetEntries();
    assert.equal(legacy.order.find(e=>e.identifier==='sms_sticker_catalog').enabled,false);
    const p=setup(settings,v11);
    p.settings.phonePresetName='other';
    assert.equal(p.syncPhonePresetEntries(),false);
    assert.equal(p.order.find(e=>e.identifier==='pp_phone_stickers').enabled,false);
});

const bundledName = '📱 口袋小手机预设-v1.1';
const catRows = JSON.parse(readFileSync(new URL('../表情包示例/猫.json', import.meta.url)));

function upgrade(settings = {}, existing = null) {
    const saves = [];
    const presets = [preset];
    const preset_names = { [name]: 0 };
    if (existing) preset_names[bundledName] = presets.push(existing) - 1;
    const options = { ...preset_names };
    const manager = {
        findPreset: key => options[key],
        getSelectedPresetName: () => name,
        getPresetList: () => ({ presets, preset_names }),
        getCompletionPresetByName: key => presets[preset_names[key]],
        async savePreset(key, value, {skipUpdate}) {
            assert.equal(skipUpdate, true);
            assert.deepEqual(value, v11);
            assert.equal(options[key], undefined);
            saves.push(key);
        },
    };
    const host = {
        $: { async getJSON(url) {
            const file = decodeURI(url).split('/').at(-1);
            if (file === '猫.json') return catRows;
            assert.equal(file, '口袋小手机预设-v1.1.json');
            return structuredClone(v11);
        } },
        Option: class { constructor(key, value) { this.name = key; this.value = value; } },
        document: {
            addEventListener() {},
            getElementById: id => id === 'settings_preset_openai' && {
                add(option) { options[option.name] = option.value; },
            },
        },
        console: { warn() {} },
    };
    const p = setup(settings, preset, 100001, host);
    p.context.getPresetManager = id => id === 'openai' ? manager : null;
    return { ...p, saves, manager };
}

test('upgrade installs the exact v1.1 preset once without selecting it in the main chat', async () => {
    for (const old of [{phonePresetName:''}, {phonePresetName:'📱 旧预设',phonePresetMigratedV1:true}]) {
        const p = upgrade(old);
        assert.deepEqual(await Promise.all([p.ensureDefaultPreset(), p.ensureDefaultPreset()]), [true, true]);
        assert.deepEqual(p.saves, [bundledName]);
        assert.equal(p.manager.getSelectedPresetName(),name);
        assert.equal(p.settings.phonePresetName,bundledName);
        assert.deepEqual(p.manager.getCompletionPresetByName(bundledName), v11);
        assert.equal(p.settings.stickerPacks[0].name,'猫');
        assert.equal(p.settings.stickerPacks[0].items.length,49);
        assert.deepEqual(p.settings.stickerPacks[0].items,catRows.map(({meaning,url})=>({meaning,url})));
        p.settings.phonePresetName='📱 我的预设';
        stickers.removeStickerPack(p.settings,'猫');
        const next = upgrade(structuredClone(p.settings),v11);
        assert.equal(await next.ensureDefaultPreset(),true);
        assert.equal(next.settings.phonePresetName,'📱 我的预设');
        assert.deepEqual(next.settings.stickerPacks,[]);
        assert.deepEqual(next.saves,[]);
    }
});

test('edited presets, personal sticker URLs and character opt-outs survive the upgrade', async () => {
    const edited = structuredClone(v11);
    edited.prompts[0].content='我的设定';
    const own = { meaning:'偷看', url:'https://example.org/own.gif' };
    const p = upgrade({
        stickerPacks:[{name:'自用',items:[{...own,meaning:'自用'}]},{name:'猫',items:[own]}],
        characterOverrides:{'char:a.png':{disabledStickerPacks:['猫']}},
    }, edited);
    assert.equal(await p.ensureDefaultPreset(),true);
    assert.notEqual(p.settings.phonePresetName,bundledName);
    assert.deepEqual(p.manager.getCompletionPresetByName(bundledName),edited);
    assert.deepEqual(p.manager.getCompletionPresetByName(p.settings.phonePresetName),v11);
    assert.equal(p.phoneDataForTurn('hi',0).phoneStickers,'自用');
    assert.equal(stickers.stickerCatalog(p.settings.stickerPacks).get('偷看'),own.url);
    assert.equal(stickers.stickerCatalog(p.settings.stickerPacks).size,50);
    const same = upgrade({},v11);
    await same.ensureDefaultPreset();
    assert.deepEqual(same.saves,[]);
    assert.equal(same.settings.phonePresetName,bundledName);
});

test('failed save keeps the earlier preset and retries without reseeding deleted stickers', async () => {
    const p = upgrade({phonePresetName:'📱 旧预设'});
    const save = p.manager.savePreset;
    p.manager.savePreset = async () => { throw new Error('offline'); };
    assert.equal(await p.ensureDefaultPreset(),false);
    assert.equal(p.settings.phonePresetName,'📱 旧预设');
    assert.ok(!p.settings.phonePresetMigratedV11);
    stickers.removeStickerPack(p.settings,'猫');
    p.manager.savePreset = save;
    assert.equal(await p.ensureDefaultPreset(),true);
    assert.equal(p.settings.phonePresetName,bundledName);
    assert.deepEqual(p.settings.stickerPacks,[]);
});

const voiceIds = ['sms_voice_elevenlabs','sms_voice_minimax'];
const enabledVoices = p => p.order.filter(e => e.enabled && voiceIds.includes(e.identifier)).map(e=>e.identifier);
for (const group of [100000,100001]) {
    test('voice prompts are exclusive, editable and follow the saved API family and turn snapshot '+group, async () => {
        const p=setup({voiceConnection:'custom',activeVoiceProviderId:'minimax'}, v11, group);
        const assemble = (data=p.phoneDataForTurn('hello',0)) => p.withPhoneTurnData(data,()=>{
            p.ensurePhonePresetForGenerate();
            return p.render();
        });
        const original=p.phoneDataForTurn('voice request',0);
        const mini=p.cfg.prompts.find(e=>e.identifier==='sms_voice_minimax');
        mini.content+='\n我改的语音';
        let result=await assemble();
        assert.deepEqual(enabledVoices(p),['sms_voice_minimax']);
        assert.match(result,/minimax \/ speech-2.8-hd/);
        assert.match(result,/\(chuckle\).*我改的语音/s);
        assert.doesNotMatch(result,/ElevenLabs|\[short pause\]|\[chuckles\]/);
        p.settings.activeVoiceProviderId='elevenlabs';
        p.settings.voiceProviderConfigs.elevenlabs.model='eleven_v3';
        result=await assemble();
        assert.deepEqual(enabledVoices(p),['sms_voice_elevenlabs']);
        assert.match(result,/elevenlabs \/ eleven_v3/);
        assert.match(result,/\[softly\].*\[short pause\]/);
        assert.doesNotMatch(result,/MiniMax|\(chuckle\)|我改的语音|<#0.4#>/);
        assert.match(await assemble(original),/我改的语音/);
        p.settings.voiceCustomProviders=[{id:'custom_test',family:'elevenlabs',model:'eleven_v4',url:'https://example.org'}];
        p.settings.activeVoiceProviderId='custom_test';
        assert.match(await assemble(),/elevenlabs \/ eleven_v4/);
        p.settings.voiceCustomProviders[0].family='minimax';
        p.settings.voiceCustomProviders[0].model='speech-2.8-turbo';
        assert.match(await assemble(),/minimax \/ speech-2.8-turbo/);
        p.settings.voiceConnection='device';
        assert.doesNotMatch(await assemble(),/MiniMax|ElevenLabs|我改的语音/);
        assert.deepEqual(enabledVoices(p),[]);
        assert.match(p.render(),/<voice>口语台词<\/voice>/);
    });
}

test('only the active phone preset upgrades its mixed slot once and preserves custom instructions', () => {
    const p=setup({voiceConnection:'custom',activeVoiceProviderId:'elevenlabs'});
    p.loadBundle(v11);
    const before=structuredClone(p.cfg);
    p.settings.phonePresetName='different';
    p.syncPhonePresetEntries();
    assert.deepEqual(p.cfg,before);
    p.settings.phonePresetName=name;
    p.syncPhonePresetEntries();
    p.syncPhonePresetEntries();
    assert.deepEqual(enabledVoices(p),['sms_voice_elevenlabs']);
    assert.match(p.render(),/\[playfully\]/);
    assert.doesNotMatch(p.render(),/MiniMax/);
    for (const group of p.cfg.prompt_order) {
        assert.deepEqual(group.order.filter(e=>voiceIds.includes(e.identifier)).map(e=>e.identifier),voiceIds);
        assert.ok(!group.order.some(e=>e.identifier==='sms_voice'));
    }
    const custom=setup({voiceConnection:'custom',activeVoiceProviderId:'elevenlabs'});
    custom.cfg.prompts.find(e=>e.identifier==='sms_voice').content+='自己编写的内容';
    custom.loadBundle(v11);
    custom.syncPhonePresetEntries();
    assert.match(custom.render(),/自己编写的内容/);
    assert.doesNotMatch(custom.render(),/- MiniMax 句首/);
});

test('older SMS fixed-format ElevenLabs examples are isolated from MiniMax', () => {
    const legacy={
        prompts:[{identifier:'sms_format', content:'语音格式\n[ElevenLabs Audio Tags 写法（Eleven v3、v4）]\n<voice>[playfully] 晚安</voice>\n\n## 回复条数与发消息节奏\n按需要发送。'}],
        prompt_order:[{character_id:100001,order:[{identifier:'sms_format',enabled:true}]}],
    };
    const p=setup({voiceConnection:'custom',activeVoiceProviderId:'minimax'},legacy);
    p.loadBundle(v11);
    p.syncPhonePresetEntries();
    assert.deepEqual(enabledVoices(p),['sms_voice_minimax']);
    assert.match(p.render(),/回复条数与发消息节奏/);
    assert.doesNotMatch(p.render(),/ElevenLabs|\[playfully\]/);
    p.settings.activeVoiceProviderId='elevenlabs';
    p.syncPhonePresetEntries();
    assert.equal(p.render().split('[ElevenLabs Audio Tags 写法').length,2);
    assert.doesNotMatch(p.render(),/MiniMax/);
});
