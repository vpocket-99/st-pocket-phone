// Offline tests. Use a synthetic character and the shipped Chat Completion preset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Groups from '../groups.js';
import * as rules from '../conversation.js';
import * as stickers from '../stickers.js';

const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8');
const name = '口袋小手机预设-v1';
const preset = JSON.parse(readFileSync(new URL('../预设/' + name + '.json', import.meta.url)));

const v12 = JSON.parse(readFileSync(new URL('../预设/口袋小手机预设-v1.2.json', import.meta.url)));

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
        Groups, ...rules, ...stickers, document: {addEventListener(){}}, window: {addEventListener(){}},
        getStringHash: text => text === preset.prompts.find(p=>p.identifier==='sms_voice').content ? 8722645537026525 : 0,
        user_avatar:'', power_user:{}, getContext:()=>context, extension_settings:{'st-pocket-phone':{phonePresetName:name, ...old}},
        saveSettingsDebounced(){}, saveSettings(){}, getChatCompletionPreset:structuredClone, promptManager:pm, ...host,
    };
    const api = new Function(...Object.keys(deps), source.slice(source.indexOf('const MODULE_NAME'),source.indexOf('jQuery(async () => {'))+`
        phoneSessionActive=true;
        registerPhoneMacros();
        return {loadBundle:value=>{bundledPhonePreset=value;},getSmsHistoryCount, setCharPhoneLanguage, getLanguageMacroValue, syncPhonePresetEntries, ensurePhonePresetForGenerate, ensureDefaultPreset,
          syncContext:()=>{stPresetMounted=true;syncPhoneContextControls();},restorePhoneContextBounds,
          rememberRemovedPhonePrompt, phonePresetsForBackup, phonePresetForSave, snapshotActivePresetIntoPhoneStore,
          phoneDataForTurn, withPhoneTurnData, orderSmsInPrompt, formatPhoneThreadPlainTranscript, buildMemoryCompressAsk,
          setPhoneMemorySummary, getPhoneMemorySummary, thread:activeThread, settings:getSettings()};
    `)(...Object.values(deps));
    const order=pm.getPromptOrderForCharacter(pm.activeCharacter);
    const render=()=>order.filter(e=>e.enabled).map(e=>cfg.prompts.find(p=>p.identifier===e.identifier)?.content || '')
        .join('\n').replace(/{{(\w+)}}/g,(_,key)=>macros[key]?.() ?? '');
    return {...api, cfg, macros, context, render, order};
}

test('unlocked context repairs stale native limits without rewriting the preset or an edit', () => {
    const range={min:'512',max:'4095',value:'4095'};
    const counter={min:'512',max:'4095',value:'4095'};
    const unlock={checked:true};
    const nodes={'#openai_max_context':range,'#openai_max_context_counter':counter,'#oai_max_context_unlocked':unlock};
    const document={addEventListener(){},getElementById:id=>id==='pp-st-preset-mount'?{querySelector:q=>nodes[q]}:null};
    const p=setup({},v12,100001,{document});
    const original=structuredClone(p.cfg);
    p.syncContext();
    for(const node of [range,counter]){
        assert.equal(node.max,'2000000');
        assert.equal(node.value,'2000000');
    }
    assert.deepEqual(p.cfg,original);
    p.cfg.openai_max_context='96000';
    document.activeElement=counter;
    counter.value='123';
    p.syncContext();
    assert.equal(range.value,'96000');
    assert.equal(counter.value,'123');
    document.activeElement=null;
    p.syncContext();
    assert.equal(counter.value,'96000');
    p.cfg.max_context_unlocked=unlock.checked=false;
    p.syncContext();
    assert.equal(range.max,'4095');
    assert.equal(counter.max,'4095');
    p.cfg.max_context_unlocked=unlock.checked=true;
    p.syncContext();
    range.max='128000';
    p.restorePhoneContextBounds();
    assert.equal(range.max,'128000');
    assert.equal(counter.max,'4095');
});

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

test('v1.2 places payments between stickers and recall above history in both orders', () => {
    const names = v12.prompts.map(p => p.name);
    assert.equal(names.length, 50);
    assert.equal(new Set(names.filter(n => n !== '📱不使用')).size, names.length - 3);
    for (const name of names) assert.match(name, /^\p{Extended_Pictographic}\uFE0F?\s*.+/u);
    const ids = v12.prompts.map(p => p.identifier);
    const sequence = ['pp_phone_stickers', 'pp_phone_wallet', 'pp_phone_recall', 'pp_phone_pinned_memory', 'sms_summary', 'chatHistory', 'sms_history_end'];
    for (const { character_id, order: rows } of [{order:v12.prompts}, ...v12.prompt_order]) {
        const order = rows.map(row => row.identifier);
        assert.deepEqual([...order].sort(), ids.filter(id => character_id !== 100001 || id !== 'sms_start').sort());
        const start = order.indexOf(sequence[0]);
        const expected = character_id === 100001 ? [...sequence.slice(0,3), ...sequence.slice(4), sequence[3]] : sequence;
        assert.deepEqual(order.slice(start, start + sequence.length), expected);
    }
});

for (const group of [100000, 100001]) {
    test('wallet entry is editable, optional and independent of automatic switches ' + group, () => {
        const p = setup({}, v12, group);
        p.loadBundle(v12);
        const id = 'pp_phone_wallet';
        const entry = p.cfg.prompts.find(e => e.identifier === id);
        const row = p.order.find(e => e.identifier === id);
        assert.equal(entry.name, '💰 转账与红包');
        assert.equal(entry.system_prompt, false);
        assert.equal(entry.marker, false);
        assert.equal(row.enabled, true);
        assert.match(p.render(), /<转账>52 奶茶钱<\/转账>.*<红包>88.88 生日快乐<\/红包>/);
        entry.content = '本人的钱包格式';
        p.syncPhonePresetEntries({stickerList:''});
        assert.equal(p.render().split(entry.content).length, 2);
        assert.doesNotMatch(p.render(), /【虚拟钱包】/);
        row.enabled = false;
        p.syncPhonePresetEntries({stickerList:'开心'});
        p.ensurePhonePresetForGenerate();
        assert.equal(row.enabled, false);
        assert.doesNotMatch(p.render(), /本人的钱包格式|【虚拟钱包】/);
        assert.match(p.render(), /【撤回消息】/);
        const restored = setup({}, JSON.parse(JSON.stringify(p.cfg)), group);
        restored.loadBundle(v12);
        restored.syncPhonePresetEntries();
        assert.doesNotMatch(restored.render(), /本人的钱包格式|【虚拟钱包】/);
        restored.order.find(e => e.identifier === id).enabled = true;
        assert.match(restored.render(), /本人的钱包格式/);
    });

    test('recall can be edited and disabled independently of automatic switches ' + group, () => {
        const p = setup({}, v12, group);
        p.loadBundle(v12);
        const prompt = p.cfg.prompts.find(e => e.identifier === 'pp_phone_recall');
        const row = p.order.find(e => e.identifier === prompt.identifier);
        assert.equal(prompt.name, '↩️ 撤回消息');
        assert.equal(prompt.marker, false);
        assert.equal(prompt.system_prompt, false);
        assert.equal(row.enabled, true);
        assert.match(p.render(), /<撤回>想撤回的原话<\/撤回>/);
        prompt.content = '这是我改的撤回规则';
        p.syncPhonePresetEntries({stickerList:'比心'});
        assert.equal(p.render().split(prompt.content).length, 2);
        assert.doesNotMatch(p.render(), /<撤回>/);
        row.enabled = false;
        p.context.characterId = 1;
        p.syncPhonePresetEntries({stickerList:''});
        p.ensurePhonePresetForGenerate();
        assert.equal(row.enabled, false);
        assert.doesNotMatch(p.render(), /这是我改的撤回规则|<撤回>/);
        row.enabled = true;
        assert.match(p.render(), /这是我改的撤回规则/);
    });
}

test('existing phone presets gain only the missing recall entry, including the native edit copy', () => {
    const old = structuredClone(v12);
    old.prompts[0].content = '保留我的修改';
    for (const rows of [old.prompts, ...old.prompt_order.map(g => g.order)]) {
        rows.splice(rows.findIndex(row => row.identifier === 'pp_phone_recall'), 1);
    }
    const p = setup({}, old);
    const saved = structuredClone(old);
    p.context.getPresetManager = () => ({getSelectedPresetName: () => name, getCompletionPresetByName: () => saved});
    p.loadBundle(v12);
    p.settings.phonePresetName = '别的预设';
    p.syncPhonePresetEntries();
    assert.deepEqual(p.cfg, old);
    assert.deepEqual(saved, old);
    p.settings.phonePresetName = name;
    p.syncPhonePresetEntries();
    p.syncPhonePresetEntries();
    const expected = structuredClone(v12);
    expected.prompts[0].content = '保留我的修改';
    assert.deepEqual(saved, expected);
    assert.deepEqual(p.cfg.prompts, expected.prompts);
    for (const g of p.cfg.prompt_order) {
        const entries = g.order.filter(e => e.identifier === 'pp_phone_recall');
        assert.deepEqual(entries, [{identifier:'pp_phone_recall', enabled:true}]);
    }
});

test('explicit removal of a seeded prompt survives export, reopening and automatic toggles', () => {
    const p = setup({}, v12);
    const id = 'pp_phone_recall';
    p.rememberRemovedPhonePrompt(p.cfg, id);
    for (const rows of [p.cfg.prompts, ...p.cfg.prompt_order.map(g => g.order)]) {
        rows.splice(rows.findIndex(row => row.identifier === id), 1);
    }
    const fresh = setup({}, JSON.parse(JSON.stringify(p.cfg)));
    fresh.loadBundle(v12);
    fresh.syncPhonePresetEntries();
    for (const rows of [fresh.cfg.prompts, ...fresh.cfg.prompt_order.map(g => g.order)]) {
        assert(!rows.some(row => row.identifier === id));
    }
});

test('phone snapshots take the named preset during a switch and refresh stale backup copies', () => {
    const p = setup({}, v12);
    const named = structuredClone(v12);
    named.prompts[0].content = 'correct name';
    p.cfg.prompts[0].content = 'previously selected';
    const manager = p.context.getPresetManager();
    manager.getCompletionPresetByName = key => key === name ? named : null;
    p.context.getPresetManager = () => manager;
    p.snapshotActivePresetIntoPhoneStore(name);
    assert.deepEqual(p.settings.phonePresets[name].settings, named);
    named.prompts[0].content = 'latest saved';
    const copies = p.phonePresetsForBackup(p.settings);
    assert.deepEqual(copies[name].settings, named);
    assert.equal(p.settings.phonePresets[name].settings.prompts[0].content, 'correct name');
});

test('both shipped presets and all orders only reference supported memory fields', () => {
    for (const [bundle, expected] of [[preset, ['sms_memory']], [v12, ['pp_phone_pinned_memory', 'sms_memory']]]) {
        for (const list of [bundle.prompts, ...bundle.prompt_order.map(group => group.order)]) {
            assert.deepEqual(list.map(row => row.identifier).filter(id => /memory/i.test(id)), expected);
        }
        const text = bundle.prompts.map(row => row.content).join('\n');
        assert.doesNotMatch(text, /\{\{getvar::[^}]*memory/i);
        assert.equal(text.split('{{phoneMemory}}').length, 2);
        assert.equal(text.split('{{phonePinnedMemory}}').length, bundle === v12 ? 2 : 1);
        assert.equal(text.split('{{phoneHistory}}').length, 2);
    }
});

for (const group of [100000, 100001]) {
    test('saving a preset in an empty window keeps the saved pin preference ' + group, async () => {
        const p = setup({}, v12, group);
        const saved = structuredClone(v12);
        const id = 'pp_phone_pinned_memory';
        const row = p.order.find(e => e.identifier === id);
        const savedRow = saved.prompt_order.find(g => g.character_id === group).order.find(e => e.identifier === id);
        p.context.getPresetManager = () => ({ getSelectedPresetName: () => name, getCompletionPresetByName: () => saved });
        const snapshot = () => p.phonePresetForSave(p.cfg).prompt_order.map(g => g.order.find(e => e.identifier === id).enabled);
        for (const wanted of [true, false]) {
            savedRow.enabled = wanted;
            p.syncPhonePresetEntries();
            assert.equal(row.enabled, false);
            assert.deepEqual(snapshot(), saved.prompt_order.map(g => g.order.find(e => e.identifier === id).enabled));
            assert.equal(row.enabled, false);
            await p.withPhoneTurnData({phonePinnedMemory:'  第一行\n第二行  '}, () => {
                p.ensurePhonePresetForGenerate();
                assert.equal(row.enabled, wanted);
                assert.equal(p.macros.phonePinnedMemory(), '  第一行\n第二行  ');
            });
            assert.equal(savedRow.enabled, wanted);
        }
    });

    test('pinned notes have an independent editable slot on linked turns ' + group, async () => {
        const p = setup({}, v12, group);
        const id = 'pp_phone_pinned_memory';
        const entry = p.cfg.prompts.find(e => e.identifier === id);
        const row = p.order.find(e => e.identifier === id);
        assert.equal(entry.role, 'system');
        assert.equal(entry.content, '这是希望角色着重记住的内容：{{phonePinnedMemory}}');
        assert.equal(row.enabled, true);
        p.setPhoneMemorySummary('旧短信摘要');
        const data = p.phoneDataForTurn('问候', 0);
        const render = async () => p.orderSmsInPrompt([{role:'system', content:await p.withPhoneTurnData(data, () => {
            p.ensurePhonePresetForGenerate();
            return p.render();
        })}],data)
            .map(m => m.content).join('\n');
        entry.content = '我写的标题\n{{phonePinnedMemory}}';
        assert.doesNotMatch(await render(), /我写的标题/);
        assert.equal(row.enabled, false);
        data.phonePinnedMemory = '  \n\t';
        assert.doesNotMatch(await render(), /我写的标题/);
        data.phonePinnedMemory = '长岛 {{char}}';
        const text = await render();
        assert.equal(row.enabled, true);
        assert.match(text, group === 100000
            ? /我写的标题\n长岛 \{\u200B\{char}}\s+【短信长期记忆】\n旧短信摘要/
            : /【短信长期记忆】\n旧短信摘要[\s\S]*<\/ChatHistory>[\s\S]*我写的标题\n长岛 \{\u200B\{char}}/);
        assert.doesNotMatch(text, /【置顶记忆】/);
        assert.equal(text.split('长岛').length, 2);
        assert.equal(p.macros.phonePinnedMemory(), '');
        row.enabled = false;
        p.syncPhonePresetEntries();
        const off = await render();
        assert.doesNotMatch(off, /我写的标题|长岛|【置顶记忆】/);
        assert.match(off, /旧短信摘要/);
        p.cfg.prompts.splice(p.cfg.prompts.indexOf(entry),1);
        p.order.splice(p.order.indexOf(row),1);
        p.rememberRemovedPhonePrompt(p.cfg,id);
        assert.doesNotMatch(await render(), /长岛/);
    });
}

test('old linked presets still receive a single pin separate from the summary', async () => {
    const p = setup();
    p.setPhoneMemorySummary('旧摘要');
    const data = p.phoneDataForTurn('早安',0);
    data.phonePinnedMemory = '早起';
    const body = await p.withPhoneTurnData(data, p.render);
    assert.match(body, /旧摘要/);
    assert.doesNotMatch(body, /早起/);
    const messages = p.orderSmsInPrompt([{role:'system', content:body}],data);
    assert.equal(messages[0].content, data.phonePinnedMemory);
    assert.deepEqual(p.orderSmsInPrompt(messages,data), messages);
});

test('v1.2 puts memory before the main chat and only the latest SMS after it in both orders', async () => {
    const removed = ['sms_pinned_memory', 'sms_history', 'sms_wording_limits'];
    assert.ok(!v12.prompts.some(e => removed.includes(e.identifier)));
    for (const group of [100000, 100001]) {
        const p = setup({}, v12, group);
        assert.ok(!p.order.some(e => removed.includes(e.identifier)));
        p.thread.push({role:'char', text:'上周的短信'}, {role:'user', text:'刚发的短信'});
        p.setPhoneMemorySummary('已约在北门');
        const input = rules.messageContent({role:'user', quote:{user:'甲', text:'几点？'}, text:'六点'});
        const assemble = () => p.withPhoneTurnData(p.phoneDataForTurn(input, 1), p.render);
        const text = await assemble();
        for (const value of ['上周的短信', '已约在北门', '甲回复「几点？」：六点']) {
            assert.equal(text.split(value).length, 2);
        }
        assert.match(text, /已约在北门[\s\S]*<ChatHistory>[\s\S]*<\/ChatHistory>[\s\S]*上周的短信[\s\S]*<UserInput>/);
        assert.doesNotMatch(text, /刚发的短信|用词限制|语言和口吻看原文|编号只表示先后/);
        p.settings.smsHistoryCount = 0;
        const withoutHistory = await assemble();
        assert.doesNotMatch(withoutHistory, /上周的短信/);
        assert.match(withoutHistory, /已约在北门/);
        assert.ok(withoutHistory.includes(input));
    }
});

test('v1.2 preserves the two saved orders for Venus and the four checks', () => {
    const start = v12.prompts.find(entry => entry.identifier === 'sms_thinking_rules');
    assert.equal(start.name, '⚡ 解读与回复');
    assert.equal(start.role, 'system');
    assert.match(start.content, /<thinking>我是 Venus。.*<\/thinking>/s);
    const checks = ['sms_check_format', 'sms_check_character', 'sms_check_wording', 'sms_check_language'];
    const headings = ['［格式与媒体］', '［人设与分寸］', '［套话筛查］', '［原文与翻译］'];
    for (const group of [100000, 100001]) {
        const p = setup({}, v12, group);
        const active = p.order.filter(e => e.enabled).map(e => e.identifier);
        if (group === 100000) assert.deepEqual(active.slice(-6), [...checks, start.identifier, 'pp_phone_heart']);
        else assert.deepEqual(active.slice(-8), [start.identifier, 'pp_phone_heart', 'sms_memory', ...checks, 'sms_user_input']);
        const text = p.render();
        assert.deepEqual(text.match(/^［.+］$/gm), headings);
        assert.equal(text.split('<思维引导>').length, text.split('</思维引导>').length);
        assert.equal(text.split('<thinking>我是 Venus。').length, 2);
    }
});

test('v1.2 preserves the latest custom style entries, optional emoji and recent SMS framing', () => {
    const byId = Object.fromEntries(v12.prompts.map(p => [p.identifier, p]));
    assert.equal(byId.sms_dialogue.name, '🪡角色复杂性（小真理）');
    assert.equal(byId.sms_no_cliches.name, '🪡青春电影文风（小真理）');
    assert.equal(byId.sms_memory.name, '🐹文风稳固');
    assert.doesNotMatch(byId.sms_memory.content, /{{phoneMemory}}/);
    assert.match(byId.sms_style.content, /短信节奏和长短/);
    assert.match(byId.sms_format.content, /<msg>短信内容<\/msg>，可含 Emoji。/);
    assert.match(byId.sms_history_end.content, /理解历史消息时以原文为准。回复的口吻仍按角色卡/);
    for (const group of v12.prompt_order) {
        assert.equal(group.order.find(e => e.identifier === 'sms_memory').enabled, true);
    }
});

test('v1.2 sticker instructions follow available packs per character, independent of translation', async () => {
    const id = 'pp_phone_stickers';
    const url = 'https://example.org/sticker.gif';
    for (const group of [100000,100001]) {
        const p = setup({}, v12, group);
        const {order, settings, context} = p;
        const slot = order.find(e => e.identifier === id);
        const prompt = p.cfg.prompts.find(e => e.identifier === id);
        const assemble = (data = p.phoneDataForTurn('问候', 0)) => p.withPhoneTurnData(data, () => {
            p.ensurePhonePresetForGenerate();
            return p.render();
        });
        assert.equal(p.cfg.prompts.filter(e => e.content?.includes('{{phoneStickers}}')).length, 1);
        assert.equal(order.filter(e=>e.enabled).at(-1).identifier, group === 100000 ? 'pp_phone_heart' : 'sms_user_input');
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
    const p=setup(settings,v12);
    p.settings.phonePresetName='other';
    const before = structuredClone(p.order);
    assert.equal(p.syncPhonePresetEntries(),false);
    assert.deepEqual(p.order, before);
});

const bundledName = '📱 口袋小手机预设-v1.2';
const catRows = JSON.parse(readFileSync(new URL('../表情包示例/猫.json', import.meta.url)));

function upgrade(settings = {}, existing = null, otherPresets = {}) {
    const saves = [];
    const presets = [preset];
    const preset_names = { [name]: 0 };
    if (existing) preset_names[bundledName] = presets.push(existing) - 1;
    for (const [key, value] of Object.entries(otherPresets)) preset_names[key] = presets.push(value) - 1;
    const options = { ...preset_names };
    const manager = {
        findPreset: key => options[key],
        getSelectedPresetName: () => name,
        getPresetList: () => ({ presets, preset_names }),
        getCompletionPresetByName: key => presets[preset_names[key]],
        async savePreset(key, value, {skipUpdate}) {
            assert.equal(skipUpdate, true);
            assert.deepEqual(value, v12);
            assert.equal(options[key], undefined);
            saves.push(key);
        },
    };
    const host = {
        $: { async getJSON(url) {
            const file = decodeURI(url).split('/').at(-1);
            if (file === '猫.json') return catRows;
            assert.equal(file, '口袋小手机预设-v1.2.json');
            return structuredClone(v12);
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

test('upgrade installs the exact v1.2 preset once without selecting it in the main chat', async () => {
    for (const old of [{phonePresetName:''}, {phonePresetName:'📱 旧预设',phonePresetMigratedV1:true}]) {
        const p = upgrade(old);
        assert.deepEqual(await Promise.all([p.ensureDefaultPreset(), p.ensureDefaultPreset()]), [true, true]);
        assert.deepEqual(p.saves, [bundledName]);
        assert.equal(p.manager.getSelectedPresetName(),name);
        assert.equal(p.settings.phonePresetName,bundledName);
        assert.deepEqual(p.manager.getCompletionPresetByName(bundledName), v12);
        assert.equal(p.settings.stickerPacks[0].name,'猫');
        assert.equal(p.settings.stickerPacks[0].items.length,49);
        assert.deepEqual(p.settings.stickerPacks[0].items,catRows.map(({meaning,url})=>({meaning,url})));
        p.settings.phonePresetName='📱 我的预设';
        stickers.removeStickerPack(p.settings,'猫');
        const next = upgrade(structuredClone(p.settings),v12);
        assert.equal(await next.ensureDefaultPreset(),true);
        assert.equal(next.settings.phonePresetName,'📱 我的预设');
        assert.deepEqual(next.settings.stickerPacks,[]);
        assert.deepEqual(next.saves,[]);
    }
});

test('v1.2 upgrades the old default once, without changing saved v1.1 edits or a personal choice', async () => {
    const prior = '📱 口袋小手机预设-v1.1';
    const personal = '📱 自用';
    const edited = structuredClone(v12);
    edited.prompts[0].content = '保留这条手改';
    const previous = { [prior]: structuredClone(edited), [personal]: structuredClone(edited) };
    const p = upgrade({phonePresetName:prior, phonePresetMigratedV11:true}, null, previous);
    assert.equal(await p.ensureDefaultPreset(), true);
    assert.deepEqual(p.saves, [bundledName]);
    assert.equal(p.settings.phonePresetName, bundledName);
    assert.equal(p.settings.phonePresetMigratedV12, true);
    assert.deepEqual(p.manager.getCompletionPresetByName(prior), edited);
    p.settings.phonePresetName = prior;
    await p.ensureDefaultPreset();
    assert.equal(p.settings.phonePresetName, prior);
    assert.deepEqual(p.saves, [bundledName]);
    const custom = upgrade({phonePresetName:personal, phonePresetMigratedV11:true}, null, previous);
    await custom.ensureDefaultPreset();
    assert.equal(custom.settings.phonePresetName, personal);
    assert.deepEqual(custom.manager.getCompletionPresetByName(personal), edited);
});

test('edited presets, personal sticker URLs and character opt-outs survive the upgrade', async () => {
    const edited = structuredClone(v12);
    edited.prompts[0].content='我的设定';
    const own = { meaning:'偷看', url:'https://example.org/own.gif' };
    const p = upgrade({
        stickerPacks:[{name:'自用',items:[{...own,meaning:'自用'}]},{name:'猫',items:[own]}],
        characterOverrides:{'char:a.png':{disabledStickerPacks:['猫']}},
    }, edited);
    assert.equal(await p.ensureDefaultPreset(),true);
    assert.notEqual(p.settings.phonePresetName,bundledName);
    assert.deepEqual(p.manager.getCompletionPresetByName(bundledName),edited);
    assert.deepEqual(p.manager.getCompletionPresetByName(p.settings.phonePresetName),v12);
    assert.equal(p.phoneDataForTurn('hi',0).phoneStickers,'自用');
    assert.equal(stickers.stickerCatalog(p.settings.stickerPacks).get('偷看'),own.url);
    assert.equal(stickers.stickerCatalog(p.settings.stickerPacks).size,50);
    const same = upgrade({},v12);
    await same.ensureDefaultPreset();
    assert.deepEqual(same.saves,[]);
    assert.equal(same.settings.phonePresetName,bundledName);
});

test('missing migration flag preserves an existing phone preset and its edited content', async () => {
    for (const phonePresetName of [bundledName, '']) {
        const edited = structuredClone(v12);
        edited.prompts[0].content = '手改版本';
        const p = upgrade({phonePresetName}, edited);
        await p.ensureDefaultPreset();
        assert.equal(p.settings.phonePresetName, bundledName);
        assert.equal(p.settings.phonePresetMigratedV12, true);
        assert.deepEqual(p.saves, []);
        assert.equal(p.manager.getCompletionPresetByName(bundledName).prompts[0].content, '手改版本');
    }
});

test('failed save keeps the earlier preset and retries without reseeding deleted stickers', async () => {
    const p = upgrade({phonePresetName:'📱 旧预设'});
    const save = p.manager.savePreset;
    p.manager.savePreset = async () => { throw new Error('offline'); };
    assert.equal(await p.ensureDefaultPreset(),false);
    assert.equal(p.settings.phonePresetName,'📱 旧预设');
    assert.ok(!p.settings.phonePresetMigratedV12);
    stickers.removeStickerPack(p.settings,'猫');
    p.manager.savePreset = save;
    assert.equal(await p.ensureDefaultPreset(),true);
    assert.equal(p.settings.phonePresetName,bundledName);
    assert.deepEqual(p.settings.stickerPacks,[]);
});

const voiceIds = ['sms_voice_elevenlabs','sms_voice_minimax'];
const enabledVoices = p => p.order.filter(e => e.enabled && voiceIds.includes(e.identifier)).map(e=>e.identifier);
const voiceConfig = /phoneVoice|当前语音配置|MiniMax|ElevenLabs|speech-2|eleven_v|设备朗读|其他型号|example\.org|custom_test|2\.8 轻笑示例/i;
for (const group of [100000,100001]) {
    test('voice prompts are exclusive, editable and follow the saved API family and turn snapshot '+group, async () => {
        const p=setup({voiceConnection:'custom',activeVoiceProviderId:'minimax'}, v12, group);
        const assemble = (data=p.phoneDataForTurn('hello',0)) => p.withPhoneTurnData(data,()=>{
            p.ensurePhonePresetForGenerate();
            const body = p.render();
            assert.doesNotMatch(body,voiceConfig);
            assert.equal('phoneVoice' in data,false);
            return body;
        });
        const original=p.phoneDataForTurn('voice request',0);
        assert.equal(await p.withPhoneTurnData({phoneVoice:'old config'},p.macros.phoneVoice),'');
        const mini=p.cfg.prompts.find(e=>e.identifier==='sms_voice_minimax');
        mini.content+='\n我改的语音';
        let result=await assemble();
        assert.deepEqual(enabledVoices(p),['sms_voice_minimax']);
        assert.match(result,/<#0\.4#>/);
        assert.match(result,/\(chuckle\).*我改的语音/s);
        assert.doesNotMatch(result,/ElevenLabs|\[short pause\]|\[chuckles\]/);
        p.settings.activeVoiceProviderId='elevenlabs';
        p.settings.voiceProviderConfigs.elevenlabs.model='eleven_v3';
        result=await assemble();
        assert.deepEqual(enabledVoices(p),['sms_voice_elevenlabs']);
        assert.match(result,/\[softly\].*\[short pause\]/);
        assert.doesNotMatch(result,/MiniMax|\(chuckle\)|我改的语音|<#0.4#>/);
        assert.match(await assemble(original),/我改的语音/);
        p.settings.voiceCustomProviders=[{id:'custom_test',family:'elevenlabs',model:'eleven_v4',url:'https://example.org'}];
        p.settings.activeVoiceProviderId='custom_test';
        assert.match(await assemble(),/\[short pause\]/);
        p.settings.voiceCustomProviders[0].family='minimax';
        p.settings.voiceCustomProviders[0].model='speech-2.8-turbo';
        assert.match(await assemble(),/<#0\.4#>/);
        p.settings.activeVoiceProviderId='openai';
        const relay=p.settings.voiceProviderConfigs.openai;
        relay.model='elevenlabs/eleven-v4';
        relay.url='https://example.org/openrouter/api/v1';
        await assemble();
        assert.deepEqual(enabledVoices(p),[]);
        relay.promptFamily='elevenlabs';
        const snapshot=p.phoneDataForTurn('earlier request',0);
        assert.match(await assemble(),/\[short pause\]/);
        assert.deepEqual(enabledVoices(p),['sms_voice_elevenlabs']);
        relay.promptFamily='minimax';
        assert.match(await assemble(),/我改的语音/);
        assert.deepEqual(enabledVoices(p),['sms_voice_minimax']);
        assert.match(await assemble(snapshot),/\[short pause\]/);
        relay.promptFamily='';
        await assemble();
        assert.deepEqual(enabledVoices(p),[]);
        p.settings.activeVoiceProviderId='custom_test';
        Object.assign(p.settings.voiceCustomProviders[0],{family:'openai',promptFamily:'elevenlabs'});
        assert.match(await assemble(),/\[short pause\]/);
        assert.deepEqual(enabledVoices(p),['sms_voice_elevenlabs']);
        p.settings.voiceConnection='device';
        assert.doesNotMatch(await assemble(),/MiniMax|ElevenLabs|我改的语音/);
        assert.deepEqual(enabledVoices(p),[]);
        assert.match(p.render(),/<voice>口语台词<\/voice>/);
    });

    test('old voice slots keep user edits while removing connection metadata '+group, async () => {
        const p=setup({voiceConnection:'custom',activeVoiceProviderId:'minimax'},v12,group);
        for(const entry of p.cfg.prompts.filter(e=>voiceIds.includes(e.identifier))) {
            const brand=entry.identifier==='sms_voice_minimax'?'MiniMax':'ElevenLabs';
            const legacy=brand==='MiniMax'
                ? '仅 speech-2.8 系列可在声音发生处插入 (laughs)。其他型号省略语气词。\n2.8 轻笑示例\n<#0.4#>'
                : 'v3 和 v4 使用下列写法，其他型号只写口语台词，用标点控制节奏。\n[short pause]';
            entry.content='【语音表现 · '+brand+'】\n当前语音配置为「{{phoneVoice}}」。'+legacy+'\n保留我的说明';
            entry.role='user';
        }
        for (const id of ['minimax','elevenlabs']) {
            p.settings.activeVoiceProviderId=id;
            p.syncPhonePresetEntries();
            const text=await p.withPhoneTurnData(p.phoneDataForTurn('hi',0),p.render);
            assert.doesNotMatch(text,voiceConfig);
            assert.match(text,/保留我的说明/);
            assert.match(text,id==='minimax'?/<#0\.4#>/:/\[short pause\]/);
            assert.equal(p.cfg.prompts.find(e=>e.identifier==='sms_voice_'+id).role,'user');
            assert.equal(p.syncPhonePresetEntries(),false);
        }
    });
}

test('only the active phone preset upgrades its mixed slot once and preserves custom instructions', () => {
    const p=setup({voiceConnection:'custom',activeVoiceProviderId:'elevenlabs'});
    p.loadBundle(v12);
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
    custom.loadBundle(v12);
    custom.syncPhonePresetEntries();
    assert.match(custom.render(),/自己编写的内容/);
    assert.doesNotMatch(custom.render(),voiceConfig);
});

test('older SMS fixed-format ElevenLabs examples are isolated from MiniMax', () => {
    const legacy={
        prompts:[{identifier:'sms_format', content:'语音格式\n[ElevenLabs Audio Tags 写法（Eleven v3、v4）]\n<voice>[playfully] 晚安</voice>\n\n## 回复条数与发消息节奏\n按需要发送。'}],
        prompt_order:[{character_id:100001,order:[{identifier:'sms_format',enabled:true}]}],
    };
    const p=setup({voiceConnection:'custom',activeVoiceProviderId:'minimax'},legacy);
    p.loadBundle(v12);
    p.syncPhonePresetEntries();
    assert.deepEqual(enabledVoices(p),['sms_voice_minimax']);
    assert.match(p.render(),/回复条数与发消息节奏/);
    assert.doesNotMatch(p.render(),/ElevenLabs|\[playfully\]/);
    p.settings.activeVoiceProviderId='elevenlabs';
    p.syncPhonePresetEntries();
    assert.equal(p.render().split('[playfully]').length,2);
    assert.doesNotMatch(p.render(),voiceConfig);
});

test('alternating chats reorder only request entries, retain repeated lines and never leak a timestamp or duplicate import',()=>{
    const p=setup({},v12);
    const main=(mes,send_date)=>({mes,send_date});
    const copy=until=>({mes:'<phone>saved '+until+'</phone>',extra:{pocket_phone_import:true,pocket_phone_until:until}});
    p.context.chat=[main('开场',1),copy(3),main('改约',4),copy(6),main('改约',7)];
    p.thread.push({role:'user',text:'短信甲',ts:2},{role:'char',text:'答甲',ts:3},
        {role:'user',text:'短信乙',ts:5},{role:'char',text:'答乙',ts:6},{role:'user',text:'短信丙',ts:8});
    const snapshot=structuredClone([p.context.chat,p.thread]);
    const assemble=()=>{
        const data=p.phoneDataForTurn('新来信',5);
        const rows=p.context.chat.map(m=>({role:'assistant',content:(m.extra?'Phone: ':'')+m.mes}));
        const slot=content=>({role:'system',content});
        return p.orderSmsInPrompt([slot('<ChatHistory>'),...rows,slot('</ChatHistory>\n'+data.phoneHistory),slot(data.phoneInput)],data)
            .map(m=>m.content).join('\n');
    };
    assert.match(assemble(),/开场[\s\S]*短信甲[\s\S]*答甲[\s\S]*改约[\s\S]*短信乙[\s\S]*答乙[\s\S]*改约[\s\S]*短信丙[\s\S]*新来信/);
    assert.doesNotMatch(assemble(),/saved|时间线|\d/);
    assert.deepEqual([p.context.chat,p.thread],snapshot);
    p.settings.smsHistoryCount=0;
    assert.doesNotMatch(assemble(),/saved|短信甲|答甲|短信乙|答乙|短信丙/);
    p.settings.smsHistoryCount=3;
    p.context.chat=p.context.chat.filter(m=>!m.extra);
    assert.match(assemble(),/改约[\s\S]*短信乙[\s\S]*答乙[\s\S]*改约[\s\S]*短信丙/);
    assert.doesNotMatch(assemble(),/短信甲|答甲/);
});

test('a rerolled SMS cannot see a later main-chat update; moving entries adds no chat records',()=>{
    const p=setup({},v12);
    p.context.chat=[{mes:'original',send_date:1},{mes:'later',send_date:20}];
    p.thread.push({role:'user',text:'question',ts:5},{role:'char',text:'old reply',ts:6});
    const data=p.phoneDataForTurn('question',0);
    const messages=['<ChatHistory>','original','later','</ChatHistory>'].map(content=>({role:'system',content}));
    assert.deepEqual(p.orderSmsInPrompt(messages,data).map(m=>m.content),['<ChatHistory>','original','</ChatHistory>']);
    assert.equal(p.context.chat.length,2);
    assert.equal(p.thread.length,2);
});

test('a missing import date still anchors SMS before later main-chat messages and not before unrelated earlier prose',()=>{
    const p=setup({},v12);
    p.context.chat=[{mes:'opening'},{mes:'<phone>copied</phone>', extra:{pocket_phone_import:true,pocket_phone_until:10}},{mes:'follow-up'}];
    p.thread.push({role:'user',text:'old text',ts:5},{role:'char',text:'old reply',ts:6},{role:'user',text:'current',ts:12});
    const data=p.phoneDataForTurn('question',3);
    const messages=['<ChatHistory>','opening','Phone: <phone>copied</phone>','modified by regexp','</ChatHistory>'].map(content=>({role:'system',content}));
    const result=p.orderSmsInPrompt(messages,data).map(m=>m.content).join('\n');
    assert.match(result,/opening[\s\S]*old text[\s\S]*old reply[\s\S]*modified by regexp/);
    assert.doesNotMatch(result,/copied|current/);
    assert.equal(data.phoneHistory,'用户甲: current');
});

test('phone history keeps the character’s own recall, respects user visibility and preserves late quotes', () => {
    const p = setup();
    const quote = {text:'先前的原话',user:'用户甲'};
    p.thread.push(
        {role:'user',text:'不带回',quote,recall:'hidden'},
        {role:'user',text:'看见了',recall:'seen'},
        {role:'user',text:'普通回复',quote,recall:'local'},
        {role:'char',text:'只有角色知道',recall:'char'},
    );
    const data = p.phoneDataForTurn('早', 4);
    assert.equal(data.phoneHistory, '用户甲: 用户撤回了一条消息\n用户甲: 用户撤回了一条消息：看见了\n用户甲回复「先前的原话」：普通回复\n甲: [已撤回] 只有角色知道');
});

test('heart prompt migrates once after the reading without overriding personal wording or switches', () => {
    const old = structuredClone(v12);
    const id = 'pp_phone_heart';
    const guide = 'sms_thinking_rules';
    old.prompts.find(p => p.identifier === guide).content = '保留我的解读';
    for (const rows of [old.prompts, ...old.prompt_order.map(g => g.order)]) {
        rows.splice(rows.findIndex(row => row.identifier === id), 1);
    }
    const saved = structuredClone(old);
    const p = setup({}, old);
    p.context.getPresetManager = () => ({getSelectedPresetName: () => name, getCompletionPresetByName: () => saved});
    p.loadBundle(v12);
    p.syncPhonePresetEntries();
    for (const cfg of [p.cfg, saved]) {
        assert.equal(cfg.prompts.find(e => e.identifier === guide).content, '保留我的解读');
        assert.match(cfg.prompts.find(e => e.identifier === id).content, /<心理话>.+<\/心理话>/);
        for (const {order} of cfg.prompt_order) {
            const at = order.findIndex(e => e.identifier === guide);
            assert.deepEqual(order[at+1], {identifier:id, enabled:true});
        }
    }
    p.order.find(e => e.identifier === id).enabled = false;
    p.syncPhonePresetEntries();
    assert.doesNotMatch(p.render(), /<心理话>/);
    p.rememberRemovedPhonePrompt(old, id);
    const fresh = setup({}, old);
    fresh.loadBundle(v12);
    fresh.syncPhonePresetEntries();
    assert(!fresh.cfg.prompts.some(e => e.identifier === id));
});
