import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basicPhonePreset, phoneRule, entryProblem, presetProblem } from '../preset-rules.js';
import * as Groups from '../groups.js';
import { branchMessages } from '../branches.js';

const load = version => JSON.parse(readFileSync(new URL('../预设/口袋小手机预设-' + version + '.json', import.meta.url)));
const bundle = load('v1.2');
const byId = (list, id) => list.find(p => p.identifier === id);

test('basic preset has independent orders, native markers and only phone extension data', () => {
    const p = basicPhonePreset(bundle);
    assert.deepEqual(Object.keys(p.extensions), ['st-pocket-phone']);
    assert.equal(Groups.installEntries(p), false);
    assert.deepEqual(p.prompt_order.map(g => g.character_id), [100000,100001]);
    assert.equal(presetProblem(p, structuredClone(p)), undefined);
    for (const { order } of p.prompt_order) {
        assert.equal(new Set(order.map(e => e.identifier)).size, order.length);
        for (const prompt of p.prompts) {
            const rule = phoneRule(prompt);
            if (!rule) continue;
            const row = byId(order, prompt.identifier);
            assert.ok(row, prompt.identifier);
            if (rule === '群聊必需') assert.equal(row.groupEnabled, true);
            if (rule === '自动' || rule === '群聊必需') assert.equal(row.enabled, false);
            if (rule === '必需' || rule === '私聊必需') assert.equal(row.enabled, true);
        }
        for (const id of ['pp_phone_heart','pp_phone_recall','pp_phone_wallet','sms_thinking_rules']) {
            assert.equal(byId(order, id).enabled, false);
            assert.equal(phoneRule(byId(p.prompts, id)), undefined);
        }
    }
    p.prompts[0].content = '我的改动';
    p.prompt_order[0].order.reverse();
    assert.deepEqual(bundle, load('v1.2'));
    assert.notDeepEqual(p, basicPhonePreset(bundle));
});

test('protected slots retain names, variables and syntax without freezing the rest of the text', () => {
    for (const preset of [load('v1'),load('v1.1'),bundle,basicPhonePreset(bundle)]) {
        assert.equal(presetProblem(preset, structuredClone(preset)), undefined);
        for (const p of preset.prompts.filter(phoneRule)) {
            assert.ok(entryProblem(p, {...p,name:'改名'}), p.identifier);
            assert.ok(entryProblem(p, null));
            for (const [macro] of (p.content || '').matchAll(/{{(phone(?!Voice)\w+|Language)}}/g)) {
                assert.ok(entryProblem(p, {...p,content:p.content.replaceAll(macro,'')}), macro);
            }
        }
    }
    const changed = structuredClone(bundle);
    changed.prompt_order[0].order.reverse();
    byId(changed.prompts,'sms_user_input').content = '来自 {{user}} 的 {{ phoneInput }}';
    byId(changed.prompts,'sms_format').content = '<msg>字</msg> <voice>音</voice> <ima>图</ima>';
    assert.equal(presetProblem(bundle,changed), undefined);
    for (const [id, fragment] of [['sms_format','</msg>'],['sms_summary','<ChatHistory>'],['sms_history_end','</ChatHistory>'],
        ['pp_group_format','姓名：<msg>'],['pp_phone_multilang','</i18n>'],['pp_phone_stickers','</表情>']]) {
        const p = byId(bundle.prompts,id);
        assert.ok(entryProblem(p, {...p,content:p.content.replaceAll(fragment,'')}), id);
    }
});

test('whole updates cannot drop protected slots or disable required rows in either order', () => {
    const p = basicPhonePreset(bundle);
    for (const index of [0,1]) {
        for (const id of ['sms_user_input','sms_format','pp_group_members','pp_group_format','chatHistory']) {
            const edited = structuredClone(p);
            const rows = edited.prompt_order[index].order;
            byId(rows,id)[id.startsWith('pp_group_')?'groupEnabled':'enabled'] = false;
            assert.ok(presetProblem(p,edited),id);
            rows.splice(rows.indexOf(byId(rows,id)),1);
            assert.ok(presetProblem(p,edited),id);
            // Opening an older preset never forces back a slot the user already removed.
            assert.equal(presetProblem(edited,structuredClone(edited)),undefined);
        }
    }
});

test('both basic orders work in private and group branches with a single input, memory and history', () => {
    const p = basicPhonePreset(bundle);
    for (const {order} of p.prompt_order) {
        const original = structuredClone(order);
        for (const group of [null,{translate:true},null]) {
            for (const row of order) row.enabled = Groups.modeEnabled(row, byId(original,row.identifier), group) ?? row.enabled;
            const prompts = group ? p.prompts.map(e => Groups.adapt(e)) : p.prompts;
            const data = {phoneInput:'测试来信',phoneHistory:'昨日短信',phoneMemory:'笔记原文', group,
                phoneGroupMentions:'本轮点名', phoneGroupMembers:'名单原文', Language:'中文'};
            const messages = branchMessages({prompts,order,data,card:{name:'甲'},user:{name:'乙'}});
            const text = messages.map(m=>m.content).join('\n');
            for (const value of [data.phoneInput,data.phoneHistory,data.phoneMemory]) assert.equal(text.split(value).length,2);
            assert.equal(text.includes('本轮点名'),!!group);
            assert.equal(text.includes('姓名：<msg>'),!!group);
            assert.equal(text.includes('正在和'),!group);
            assert.equal(text.includes('名单原文'),!!group);
            assert.doesNotMatch(text,/{{|<thinking>|<心理话>/);
        }
        assert.deepEqual(order,original);
    }
});

test('a second copy stays removable and trigger changes cannot silently suppress the input', () => {
    const basic = basicPhonePreset(bundle);
    const input = byId(basic.prompts,'sms_user_input');
    const copy = {...input, identifier:'draft'};
    basic.prompts.push(copy);
    assert.equal(phoneRule(copy,basic),undefined);
    assert.equal(phoneRule(input,basic),'必需');
    assert.ok(entryProblem(input,{...input,role:'assistant'}));
    assert.ok(entryProblem(input,{...input,injection_trigger:['normal']}));
    assert.equal(entryProblem(input,{...input,injection_trigger:['quiet']}),undefined);
});
