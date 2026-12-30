import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Groups from '../groups.js';
import { createTagStreamParser, messageContent } from '../conversation.js';
import { exportThread, importThread, sceneBackground } from '../branches.js';
import { actOnPayment, paymentUpdate } from '../wallet.js';

async function parse(raw, group = { members: [] }, width = 1) {
    const out = [];
    const parser = createTagStreamParser(b => out.push(b), null, Groups.resolver(group, '小言'));
    for (let i = 0; i < raw.length; i += width) await parser.push(raw.slice(i, i + width));
    await parser.end();
    return { out, heart: parser.getHeart(), thinking: parser.getThinking() };
}

test('names survive every split and never come from hidden notes, labels or translations', async () => {
    const raw = '<thinking>\n甲：<msg>测试</msg>\n</thinking>\n<心理话>乙：心声</心理话>\n' +
        '<photo_memory id="1">丙：<msg>不是发言</msg></photo_memory>\n' +
        ' 林川： <msg>时间 12:30</msg><表情>偷看</表情>\n沈 屿: <voice>Hi<i18n>你好</i18n></voice>\n' +
        '山：<ima>山</ima>\n海：<撤回>海</撤回>\n江：<转账>12 车费</转账>\n河：<红包>10</红包>\n<msg>缺名字</msg>';
    for (const width of [1,2,3,5,9,10,30,raw.length]) {
        const { out, heart, thinking } = await parse(raw, undefined, width);
        assert.deepEqual(out.map(x => x.speaker), ['林川','林川','沈 屿','山','海','江','河','']);
        assert.deepEqual(out.map(x => x.role), ['char','sticker','voice','photo','char','char','char','char']);
        assert.equal(out[0].text, '时间 12:30');
        assert.equal(out[4].recall, 'char');
        assert.equal(out[6].payment.kind, 'packet');
        assert.equal(heart, '乙：心声');
        assert.match(thinking, /测试/);
    }
});

test('lock, aliases, impersonation and fallback do not manufacture a new member', async () => {
    const g = { members: [{ name:'沈屿', aliases:['小沈'] }], locked:true };
    const { out } = await parse('小言：<msg>冒充</msg>\n新手：<msg>新</msg>\n小沈：<msg>好</msg>\n<msg>谁</msg>', g);
    assert.deepEqual(out, [{ role:'char', speaker:'沈屿', text:'好' }]);
    assert.deepEqual((await parse('小言：<msg>冒充</msg>')).out, []);
    assert.deepEqual((await parse('小沈: 可以',g)).out, [{role:'char',speaker:'沈屿',text:'可以'}]);
    assert.equal((await parse('没有人名')).out[0].speaker, '');
    assert.equal((await parse('<心理话>未闭合\n小沈：<msg>可以</msg>',g)).out[0].speaker, '沈屿');
});

test('reroll cleans up transient names but keeps manual profiles and locked members', () => {
    const g = { members:[] };
    for (const name of ['林','陆','陈','江']) Groups.add(g, name, name === '陈');
    Groups.prune({group:g, messages:[{speaker:'林'}]}, [{name:'陆'}]);
    assert.deepEqual(g.members.map(x=>x.name), ['林','陆','陈']);
    g.locked = true;
    Groups.prune({group:g, messages:[]});
    assert.equal(g.members.length,3);
});

test('portable transcript contains identities, not avatar, voice, wallet or main binding', () => {
    const group = { members:[{name:'林',aliases:['Lin'],language:'en'}], locked:true, started:true,
        avatarDataUrl:'private-photo', voiceElevenLabs:'private-id', importState:{lastMsgTs:30} };
    const messages = [{role:'char',speaker:'林',text:'早'}, {role:'user',text:'好',quote:{group:true,user:'小言', name:'林',text:'早'}},
        {role:'user',text:'红包', recipient:'林', payment:{id:'x'}}];
    const data = exportThread({title:'群一',group,messages,mainChatId:'only-main'},'card');
    assert.doesNotMatch(JSON.stringify(data),/private-|only-main|importState|payment/);
    const rec = importThread(data,'new');
    assert.equal(rec.kind,'branch');
    assert.equal(rec.messages[0].speaker,'林');
    assert.equal(Groups.resolver(rec.group,'小言')('Lin'),'林');
    assert.equal(messageContent(rec.messages[1]),'小言回复林「早」：好');
    assert.equal(messageContent(rec.messages[2]),'给林 红包');
});

test('member name is preserved through wallet receipt and notice', async () => {
    const {out} = await parse('陆鸣：<红包>30 饭钱</红包>');
    const msg = out[0], entries = [];
    msg.payment.id = 'gift';
    assert.equal(actOnPayment(entries,out,msg,'card',msg.speaker,'claim','refund'), '');
    assert.equal(entries[0].peer,'陆鸣');
    assert.match(paymentUpdate(out.at(-1).paymentNotice),/陆鸣/);
});

test('five group guides separate proactive opening and never hardcode the card name', () => {
    assert.deepEqual(Groups.scenes.map(s=>s.title),['合租群','朋友群','工作群','家庭群','自定义']);
    for(const item of Groups.scenes) {
        const opening = [];
        assert.doesNotMatch(sceneBackground(item.scene,opening), /仅角色先发|{{char}}/);
        assert.equal(opening.length,1);
    }
});

function personalPreset() {
    const prompts = [
        {identifier:'main', content:'私聊'},
        {identifier:'sms_thinking_rules',role:'user',content:'手改内容 <thinking>本轮解读</thinking>'},
        {identifier:'pp_phone_heart', content:'私聊心理话'},
        {identifier:'sms_user_input', content:'{{phoneInput}}'},
    ];
    return {
        prompts, extensions:{custom:true},
        prompt_order:[100000,100001].map(character_id => ({
            character_id, order:prompts.map(({identifier})=>({identifier,enabled:identifier==='sms_user_input'||character_id===100000})),
        })),
    };
}

test('native entries seed once, preserving both personal orders, custom readings and deletions', () => {
    const settings = personalPreset(), before = structuredClone(settings);
    assert.ok(Groups.installEntries(settings));
    const original = p => !p.identifier.startsWith('pp_group_');
    const guide = settings.prompts.find(p => p.identifier === 'pp_group_thinking');
    assert.equal(guide.role,'user');
    assert.ok(guide.content.startsWith(before.prompts[1].content));
    assert.deepEqual(settings.prompts.filter(original),before.prompts);
    for (const [i,{order}] of settings.prompt_order.entries()) {
        assert.deepEqual(order.filter(original), before.prompt_order[i].order);
        assert.equal(order.filter(e => !original(e)).length,8);
        assert.ok(order.every(e=>original(e)||!e.enabled));
        for (const key of ['thinking','heart']) {
            assert.equal(order.find(e=>e.identifier==='pp_group_'+key).groupEnabled,i===0);
        }
    }
    guide.content = '我的新规则';
    settings.prompts = settings.prompts.filter(e => e.identifier !== 'pp_group_check');
    settings.prompt_order[0].order = settings.prompt_order[0].order.filter(e => e.identifier !== 'pp_group_scene');
    const edited = structuredClone(settings);
    assert.equal(Groups.installEntries(settings),false);
    assert.deepEqual(settings,edited);
    assert.equal(Groups.installEntries({prompts:[{identifier:'main'}],prompt_order:[]}),false);
});

test('group-only edits and temporary translation mutes survive whole-preset saves and returning to private', () => {
    const saved = personalPreset();
    Groups.installEntries(saved);
    const live = structuredClone(saved);
    const order = live.prompt_order[0].order;
    const source = row => saved.prompt_order[0].order.find(e => e.identifier === row.identifier);
    const switchTo = group => {
        for (const row of order) row.enabled = Groups.modeEnabled(row, source(row), group) ?? row.enabled;
    };
    const byId = id => order.find(row => row.identifier === id);
    switchTo({translate:false});
    assert.equal(byId('pp_group_translation').enabled,false);
    assert.equal(byId('main').enabled,false);
    assert.equal(Groups.canToggle('main',{}),false);
    assert.equal(Groups.canToggle('pp_group_heart',null),false);
    const heart = byId('pp_group_heart');
    assert.equal(heart.enabled,true);
    heart.enabled = false;
    Groups.saveModeSwitch(heart,source(heart));
    const copy = structuredClone(live);
    Groups.restoreOrder(copy,saved);
    assert.deepEqual(copy,saved);
    switchTo(null);
    assert.equal(byId('main').enabled,true);
    assert.ok(order.filter(e=>e.identifier.startsWith('pp_group_')).every(e=>!e.enabled));
    switchTo({});
    assert.equal(byId('pp_group_translation').enabled,true);
    assert.equal(heart.enabled,false);
    assert.equal(byId('pp_group_thinking').enabled,true);
});

test('group variables are data only and never contain personal voice or avatar settings', () => {
    const group = {locked:true, members:[{name:'甲',aliases:['小甲'],voice:'private',avatar:'private'}]};
    const vars = Groups.variables(group,'朋友群','背景',m=> m ? '日语' : '英语');
    assert.deepEqual(vars,{Language:'英语',phoneGroupLanguages:'甲（日语）',phoneGroupTitle:'朋友群',phoneGroupMembers:'甲（别名 小甲） · 日语',phoneGroupLock:'锁定',phoneGroupScene:'背景'});
    const prompt = {identifier:'pp_group_format',content:'已编辑'};
    assert.equal(Groups.adapt(prompt).content,'已编辑');
    assert.equal(Groups.adapt(prompt,{format:'旧规则'}).content,'旧规则');
});

test('upgrading the translation template leaves customized content, switches and removals alone', () => {
    const legacy = '外语文字、语音和图片描述在各自气泡闭合前附 <i18n>简体中文译文</i18n>。中文无需翻译，不翻译姓名或表演标记。';
    for (const content of [legacy,legacy+'自定义','',null]) {
        const s = personalPreset();
        Groups.installEntries(s);
        s.extensions['st-pocket-phone'].groupEntries=1;
        const id='pp_group_translation';
        const p = s.prompts.find(e=>e.identifier===id);
        if (content===null) s.prompts.splice(s.prompts.indexOf(p),1);
        else p.content=content;
        s.prompt_order[0].order.find(e=>e.identifier===id).groupEnabled=false;
        const order=structuredClone(s.prompt_order);
        assert.ok(Groups.installEntries(s));
        assert.deepEqual(s.prompt_order,order);
        assert.equal(s.prompts.find(e=>e.identifier===id)?.content,content===legacy ? Groups.rules.translation : content??undefined);
        assert.equal(Groups.installEntries(s),false);
    }
});

test('group mention guidance updates stock interaction only once, preserving edits and switches', () => {
    for (const manual of [false,true]) {
        const s=personalPreset();
        Groups.installEntries(s);
        const interaction = s.prompts.find(e=>e.identifier==='pp_group_interaction');
        const original = Groups.rules.interaction.split('\n')[0];
        s.extensions['st-pocket-phone'].groupEntries=2;
        interaction.content=manual ? original+' 手动补充' : original;
        const before=structuredClone(s.prompt_order);
        assert.ok(Groups.installEntries(s));
        if (manual) assert.equal(interaction.content,original+' 手动补充');
        else assert.match(interaction.content,/<msg> 正文开头 @{{user}} .*@群成员/);
        assert.deepEqual(s.prompt_order,before);
        assert.equal(Groups.installEntries(s),false);
    }
});

test('stock group hearts upgrade once without changing any other prompt or either order', () => {
    const legacy = [
        '在第一条气泡之前可单独写一次 <心理话>，仅为本轮有必要展示内心的发言人逐行写“姓名：第一人称心声”，用 </心理话> 闭合。不要混入正文。',
        '在第一条气泡之前可单独写一次 <心理话>，用 </心理话> 闭合。若本轮有短信解读，就放在解读之后。\n只为本轮有必要展示内心的发言人逐行写“姓名：第一人称心声”，不要混入正文。',
    ];
    for (const content of [...legacy,legacy[1]+' 手改','',null]) {
        const s = personalPreset();
        Groups.installEntries(s);
        s.extensions['st-pocket-phone'].groupEntries = content === legacy[0] ? 1 : 3;
        const heart = p => p.identifier === 'pp_group_heart';
        if (content === null) s.prompts = s.prompts.filter(p => !heart(p));
        else s.prompts.find(heart).content = content;
        const expected = structuredClone(s);
        expected.extensions['st-pocket-phone'].groupEntries = 5;
        if (legacy.includes(content)) expected.prompts.find(heart).content = Groups.rules.heart;
        assert.ok(Groups.installEntries(s));
        assert.deepEqual(s,expected);
        assert.equal(Groups.installEntries(s),false);
    }
});

test('mention addressing uses canonical names per input, excludes emails and preserves manual preset edits',()=>{
    const group={members:[{name:'明',aliases:['小明']},{name:'明明',aliases:['Ming']}]};
    assert.equal(Groups.mentionTargets(group,'用户甲',['@明明 ＠Ming @小明 问题','x@明.com','＠明 你好 @用户甲']),
        '【本轮用户直接点名】第1条 → 明明、明；第3条 → 明');
    assert.equal(Groups.mentionTargets(group,'用户甲',['@Mingyu a@Ming.com @用户甲']),'');
    for (const manual of [true,false]) {
        const s=personalPreset();
        Groups.installEntries(s);
        s.extensions['st-pocket-phone'].groupEntries=4;
        const interaction=s.prompts.find(e=>e.identifier==='pp_group_interaction');
        const previous=Groups.rules.interaction.split('\n').slice(0,2).join('\n');
        interaction.content=manual?previous+'手改':previous;
        const before=structuredClone(s.prompt_order);
        Groups.installEntries(s);
        assert.equal(interaction.content,manual?previous+'手改':Groups.rules.interaction);
        assert.deepEqual(s.prompt_order,before);
    }
});

test('signed boundaries, misplaced names and translations survive every stream split',async()=>{
    const group={members:[{name:'林川',aliases:['小林']},{name:'阿洛',aliases:[]}]};
    const text='**小林**：<msg>はい<i18n>在</i18n>\n**阿洛：**\n<msg>Hello</msg><i18n>你好</i18n>\n'+
        '林川：<voice>待って</voice>\n<i18n>等等</i18n>\n阿洛：<ima>Light</ima><i18n>灯</i18n>\n'+
        '林川：<msg>在</msg><msg>阿洛：OK</msg><msg>无署名</msg>';
    for(let n=1;n<=text.length;n++){
        const {out}=await parse(text,group,n);
        assert.deepEqual(out.map(b=>[b.speaker,b.text]),[
            ['林川','はい<i18n>在</i18n>'],['阿洛','Hello<i18n>你好</i18n>'],
            ['林川','待って<i18n>等等</i18n>'],['阿洛','Light<i18n>灯</i18n>'],
            ['林川','在'],['阿洛','OK'],['','无署名'],
        ],'chunk '+n);
    }
});

test('first group bubble streams immediately and a rejected reply never donates a translation',async()=>{
    const group={members:[{name:'阿洛',aliases:[]}],locked:true};
    const rows=[],updated=[];
    const parser=createTagStreamParser(b=>rows.push(b),null,Groups.resolver(group,'小夏'),b=>updated.push(b.text));
    await parser.push('阿洛：<msg>OK</msg>');
    assert.equal(rows.length,1);
    await parser.push('陌生人：<msg>Hi</msg><i18n>不属于第一条</i18n>');
    await parser.push('\n阿洛：<msg>Go</msg>');
    await parser.push('<i18n>走</i18n>');
    await parser.end();
    assert.deepEqual(rows.map(b=>b.text),['OK','Go<i18n>走</i18n>']);
    assert.deepEqual(updated,['Go<i18n>走</i18n>']);
});

test('the checked participants determine whether the user takes part and how many contacts are required', () => {
    for (const [me, n, ready, direct, spectator] of [
        [true,0,true,false,false], [true,1,true,true,false], [true,2,true,false,false],
        [false,0,false,false,true], [false,1,false,false,true], [false,2,true,false,true], [false,4,true,false,true],
    ]) {
        const {hint,...plan}=Groups.participantPlan(me,n);
        assert.deepEqual(plan,{ready,direct,spectator});
        assert.ok(hint);
    }
});
