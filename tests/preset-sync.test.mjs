import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Library from '../preset-sync.js';
import { linkedMessages } from '../linked-prompt.js';
import { basicPhonePreset } from '../preset-rules.js';

const bundle = JSON.parse(readFileSync(new URL('../预设/口袋小手机预设-v1.2.json',import.meta.url)));
const def = '📱 口袋小手机预设-v1.2';
const personal = '📱 手改';
function manager(records) {
    return {
        getPresetList:()=>({preset_names:Object.fromEntries(Object.keys(records).map((k,i)=>[k,i]))}),
        getCompletionPresetByName:name=>records[name],
        savePreset:()=>assert.fail('must not save host preset'),
        selectPreset:()=>assert.fail('must not switch host preset'),
    };
}

test('migration takes the current named copy and keeps differing cached and unsaved edits, including detached rows', () => {
    const old = structuredClone(bundle), named = structuredClone(bundle);
    named.prompts[0].content = '编辑版';
    named.prompt_order[1].order.reverse();
    named.prompt_order[0].order.splice(4,2);
    named.extensions.custom={ untouched:true };
    const live = structuredClone(named);
    live.temperature = 0;
    const state = {phonePresetName:personal, phonePresets:{[personal]:{settings:old}},phoneSessionBorrowed:true};
    const pm = manager({Default:bundle, [personal]:named,[def]:bundle});
    assert.ok(Library.migrate(state,pm,bundle,def,live));
    assert.equal(state.phonePresetName,personal);
    assert.deepEqual(state.phonePresets[personal].settings,named);
    assert.deepEqual(state.phonePresets[personal+'（旧缓存）'].settings,old);
    assert.deepEqual(state.phonePresets[personal+'（运行时）'].settings,live);
    assert.ok(!state.phonePresets.Default);
    assert.ok(!state.phoneSessionBorrowed);
    named.prompts[0].content='外部再次修改';
    const local=state.phonePresets[personal].settings;
    assert.equal(local.prompts[0].content,'编辑版');
    local.prompts[0].content='独立库修改';
    assert.equal(named.prompts[0].content,'外部再次修改');
    delete state.phonePresets[def];
    assert.equal(Library.migrate(state,null,bundle,def,null),false);
    assert.equal(state.phonePresets[def],undefined);
    assert.equal(local.prompts[0].content,'独立库修改');
});

test('an unavailable host defers migration, fresh installs seed only the phone library',()=>{
    const s={};
    assert.equal(Library.migrate(s,null,bundle,def),false);
    assert.deepEqual(s,{});
    assert.ok(Library.migrate(s,manager({Default:{}}),bundle,def));
    assert.deepEqual(Library.names(s),[def]);
    assert.deepEqual(s.phonePresets[def].settings,bundle);
    assert.notEqual(s.phonePresets[def].settings,bundle);
});

test('personal selection survives with no named file, and an edited legacy v1.1 is never replaced by stock',()=>{
    for (const choice of [personal,'📱 口袋小手机预设-v1.1','口袋小手机预设-v1']) {
        const old=structuredClone(bundle);
        old.prompts.pop();
        const s={phonePresetName:choice,phonePresets:{[choice]:{settings:old}}};
        Library.migrate(s,manager({[def]:bundle}),bundle,def);
        assert.equal(s.phonePresetName,choice);
        assert.deepEqual(s.phonePresets[choice].settings,old);
    }
});

test('independent copies preserve explicit switches and order selection, never the source connection',()=>{
    const s={phonePresets:{}};
    const source={...bundle,custom_url:'private',custom_include_headers:'private',proxy_password:'private',openai_model:'private'};
    assert.equal(Library.add(s,personal,source,100000),personal);
    const copy=Library.add(s,personal,source);
    assert.notEqual(copy,personal);
    assert.doesNotMatch(JSON.stringify(s),/private/);
    assert.equal(Library.selectedOrder(s.phonePresets[personal]).character_id,100000);
    assert.equal(Library.selectedOrder(s.phonePresets[copy]).character_id,100001);
    Library.selectedOrder(s.phonePresets[personal]).order.reverse();
    assert.deepEqual(s.phonePresets[copy].settings.prompt_order,source.prompt_order);
    assert.notEqual(Library.uniqueName(s.phonePresets,'__proto__'),'__proto__');
});

test('typed request parameters never inherit prompt content or unrelated host sampling values',()=>{
    const params=Library.parameters({...bundle,temperature:0,stream_openai:false,top_p:0,show_thoughts:false,custom_url:'ignored'},
        {chat_completion_source:'custom',custom_url:'host'});
    assert.equal(params.temp_openai,0);
    assert.equal(params.top_p_openai,0);
    assert.equal(params.stream_openai,false);
    assert.equal(params.show_thoughts,false);
    assert.equal(params.custom_url,'host');
    assert.equal(params.prompts,undefined);
    assert.equal(params.prompt_order,undefined);
});

function fixture() {
    const settings=basicPhonePreset(bundle);
    const order=settings.prompt_order[1].order;
    const ctx={chat:[{mes:'主聊中的问候',name:'小林'}],
        chatCompletionSettings:{prompts:[{content:'主预设泄漏'}]},
        substituteParams:t=>t.replaceAll('{{user}}','被重复展开'),
        generate:()=>assert.fail('unexpected host generation')};
    return {settings,order,ctx,fields:{description:'角色资料',persona:'用户资料'},world:{},
        char:'小林',user:'小夏',data:{phoneInput:'用户原文 {{user}}',phoneHistory:'短信历史',phoneMemory:'摘要'},
};
}

test('linked assembly follows the independent order, protects literal data and leaves host and library unchanged',async()=>{
    const f=fixture();
    const before=JSON.stringify(f);
    const result=await linkedMessages(f);
    const text=result.map(m=>m.content).join('\n');
    assert.match(text,/角色资料/);
    assert.match(text,/摘要[\s\S]*主聊中的问候[\s\S]*短信历史/);
    assert.match(text,/用户原文 {{user}}/);
    assert.doesNotMatch(text,/主预设泄漏|重复展开/);
    assert.equal(JSON.stringify(f),before);
    f.order.find(r=>r.identifier==='sms_user_input').enabled=false;
    await assert.rejects(linkedMessages(f),/phoneInput/);
});

test('linked token trimming drops main history only, including when identical to current input', async()=>{
    const f=fixture();
    f.ctx.chat=[{mes:'重复',is_user:true},{mes:'新楼层'}];
    const trimmed=[];
    f.onTrim=n=>trimmed.push(n);
    f.data.phoneInput='重复';
    f.settings.prompts.find(p=>p.identifier==='sms_user_input').content='{{phoneInput}}';
    f.ctx.getTokenCountAsync=async text=>text.split('重复').length>2?10000000:1;
    const output=await linkedMessages(f);
    assert.equal(output.filter(m=>m.content==='重复').length,1);
    assert.equal(output.at(-1).content,'重复');
    assert.deepEqual(trimmed,[1]);
    f.ctx.chat.pop();
    await assert.rejects(linkedMessages(f),/contextLimit/);
});

test('phone code has no native prompt editor, preset switches, host writes or quiet-generation fallback',()=>{
    const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');
    assert.doesNotMatch(src,/\.selectPreset\(|\.savePreset\(|settings_preset_openai|completion_prompt_manager|generateQuietPrompt\(|OAI_PRESET_CHANGED|bind_preset_to_connection/);
});

test('ordinary cached host presets stay archived and never appear as phone choices',()=>{
    const other = {prompts:[{identifier:'main', content:'host'}], prompt_order:[{character_id:1,order:[]}]};
    const s={phonePresets:{Default:{settings:other}}};
    Library.migrate(s,manager({Default:other}),bundle,def);
    assert.deepEqual(Library.names(s),[def]);
    assert.deepEqual(s.phonePresets.Default.settings,other);
    const restored={phonePresets:{}};
    Library.restore(restored,s);
    assert.deepEqual(Library.names(restored),[def]);
    assert.deepEqual(restored.phonePresets.Default.settings,other);
});

test('restoring an independent library preserves conflicting versions and both selected orders',()=>{
    const s={phonePresets:{}}, incoming={phonePresets:{}};
    Library.add(s,personal,bundle,100000);
    Library.add(incoming,personal+'（导入前）',bundle);
    Library.add(incoming,personal,bundle,100001);
    Library.restore(s,incoming);
    assert.equal(s.phonePresetName,personal);
    assert.equal(Library.names(s).length,3);
    assert.equal(s.phonePresets[personal+'（导入前） 2'].orderId,100000);
    assert.equal(s.phonePresets[personal].orderId,100001);
    s.phonePresets[personal].settings.prompts.pop();
    assert.deepEqual(incoming.phonePresets[personal].settings,bundle);
});

test('linked world information follows enabled markers and never writes main-chat timing',async()=>{
    const f=fixture();
    const entries=[{uid:0,world:'book',key:['问候'],position:0,order:100,hash:23,decorators:[],sticky:2,content:'晴天'}];
    f.ctx.getTokenCountAsync=async text=>text.length;
    f.ctx.chatMetadata={timedWorldInfo:{sticky:{},cooldown:{}}};
    f.world={getSortedEntries:async()=>structuredClone(entries),getWorldInfoSettings:()=>({world_info_depth:2})};
    const before=structuredClone(f.ctx.chatMetadata);
    const marker=f.order.find(row=>row.identifier==='worldInfoBefore');
    marker.enabled=true;
    assert.ok((await linkedMessages(f)).some(m=>m.content.includes('晴天')));
    assert.deepEqual(f.ctx.chatMetadata,before);
    marker.enabled=false;
    assert.ok(!(await linkedMessages(f)).some(m=>m.content.includes('晴天')));
});

test('phone controls follow source metadata and slider constraints without reading host values', async()=>{
    const {parameterSpecs,contextLimit} = await import('../preset-parameters.js');
    const native = {
        temp_openai:{min:'0',max:'1.5',step:'0.01',get value(){assert.fail('main preset value read');}},
        top_k_openai:{min:'0',max:'500',step:'1',sources:'openrouter,claude'},
        n_openai:{min:'1',sources:'openai,custom'},
        openai_reasoning_effort:{options:[{value:'min',textContent:'极低'},{value:'auto',textContent:'自动'}]},
    };
    for (const item of Object.values(native)) item.closest = ()=>({dataset:{source:item.sources}});
    const list = source=>parameterSpecs({source}, id=>native[id]);
    const openai=list('openai');
    assert.deepEqual(openai.slice(0,8).map(x=>x.key),['max_context_unlocked','openai_max_context','openai_max_tokens',
        'n','stream_openai','temperature','frequency_penalty','presence_penalty']);
    assert.ok(!openai.some(x=>x.key==='top_k'));
    const temp=openai.find(x=>x.key==='temperature');
    assert.deepEqual([temp.min,temp.max,temp.step],[0,1.5,0.01]);
    assert.deepEqual(openai.find(x=>x.key==='reasoning_effort').options,[['min','极低'],['auto','自动']]);
    assert.ok(list('openrouter').some(x=>x.key==='top_k'));
    assert.ok(!list('openrouter').some(x=>x.key==='n'));
    assert.equal(contextLimit({source:'openai',nativeMax:8191},true),2000000);
    assert.equal(contextLimit({source:'openai',nativeMax:8191},false),8191);
    assert.equal(contextLimit({source:'openai',model:'gpt-4o',nativeMax:2000000},false),128000);
});

test('OpenRouter transform is a generation choice and does not import routing or credentials',()=>{
    const copy=Library.portable({openrouter_middleout:'off', openrouter_model:'private',openrouter_providers:['private'], max_context_unlocked:false});
    assert.deepEqual(copy,{openrouter_middleout:'off',max_context_unlocked:false});
    assert.equal(Library.parameters(copy,{openrouter_middleout:'auto'}).openrouter_middleout,'off');
});
