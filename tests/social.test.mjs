import test from 'node:test';
import assert from 'node:assert/strict';
import * as Social from '../social.js';
import {createTagStreamParser} from '../conversation.js';

const actor = {name:'林川',profileId:'a',aliases:[]};
const participant = {name:'小满',profileId:'b',aliases:[]};
const user = {name:'叶',avatarId:'persona'};
const options = {languages:new Map(),mainName:'角色卡',mainLanguage:''};
const group = () => ({id:'source',mainChatId:'rp',messages:[],socialEnabled:true,
    socialPersona:Social.persona(user),socialRoster:['a','b'],
    group:{members:[structuredClone(actor),structuredClone(participant)]}});
const direct = () => ({id:'direct',mainChatId:'rp',messages:[],direct:true,socialReceive:true,
    socialPersona:Social.persona(user),socialRoster:['a'],
    group:{members:[structuredClone(actor)],translate:false}});
const plan = (source,...rooms)=>Social.prepare(source,[source,...rooms],user,options);
const suggestion = '{"target":1,"lines":[{"from":1,"text":"Hi","translation":"你好"}]}';

test('route by ID and explicit consent, never by a matching name or a single-member group',()=>{
    const source=group(), room=direct();
    assert.ok(plan(source,room));
    assert.equal(plan(source,{...room,direct:false}),undefined);
    assert.equal(plan(source,{...room,socialReceive:false}),undefined);
    assert.equal(plan({...source,socialEnabled:undefined},room),undefined);
    assert.equal(plan({...source,kind:'branch'},room),undefined);
    assert.equal(plan({...source,spectator:true},room),undefined);
    assert.equal(plan(source,{...room,socialPersona:'elsewhere'}),undefined);
    assert.equal(plan(source,{...room,mainChatId:'elsewhere'}),undefined);
    assert.equal(plan(source,room,{...room,id:'second'}),undefined);
    assert.equal(plan(source,{...room,messages:[{role:'user',pending:true}]}),undefined);
    assert.equal(plan(source,{...room,group:{members:[{...actor,profileId:'other'}]}}),undefined);
    assert.equal(plan(source,{...room,group:undefined,direct:false,contactId:'a'}).routes.length,1);
    source.group.members.push({name:'新人',profileId:'later'});
    assert.equal(plan(source,room),undefined);
});

test('one target, bounded plain speech, target translations, reject stale turns',()=>{
    const source=group(), room=direct();
    room.group.members[0].name='阿川';
    const prepared=plan(source,room);
    const send=(raw)=>Social.delivery(prepared,plan(source,room),raw);
    assert.deepEqual(send(suggestion).messages,[{role:'char',speaker:'阿川',speakerId:'a',text:'Hi',ppLocal:true}]);
    for (const raw of ['{','[]','null',suggestion.replace('from":1','from":2'),
        suggestion.replace('target":1','target":2'),suggestion.replace('Hi','<msg>hi</msg>'),
        suggestion.replace('Hi','<转账>1</转账>'),suggestion.replace('Hi','{{lastMessage}}'),
        JSON.stringify({target:1,lines:Array(4).fill({from:1,text:'hi'})})]) assert.equal(send(raw),undefined);
    room.group.translate=true;
    assert.equal(send(suggestion),undefined);
    const enabled=plan(source,room);
    assert.equal(Social.delivery(enabled,enabled,suggestion).messages[0].text,'Hi<i18n>你好</i18n>');
    room.messages.push({role:'char',text:'changed'});
    assert.equal(Social.delivery(enabled,plan(source,room),suggestion),undefined);
});

test('automatic room creation is opt-in and does not circumvent a muted existing recipient',()=>{
    const source=group();
    assert.equal(plan(source),undefined);
    source.socialCreate=true;
    const choices=plan(source,{...direct(),socialReceive:false});
    assert.equal(choices.routes.length,2);
    assert.equal(choices.routes[0].actors[0].profileId,'b');
    const observer=Social.createRoom(choices.routes[1],source,user,'target');
    assert.equal(observer.spectator,true);
    assert.notEqual(observer.syncMain,false);
    assert.equal(observer.group.locked,true);
    assert.equal(observer.id,'target');
    assert.equal(plan(source,observer).routes.filter(r=>r.actors.length===2).length,1);
});

test('only terminal social block can route across all SSE boundaries',async()=>{
    const response='<think>\n<social>{"target":4}</social>\n</think>\n林川：<msg>我来了</msg>\n<social>'+suggestion+'</social>';
    for(let i=1;i<response.length;i++){
        const sent=[];
        const parser=createTagStreamParser(b=>sent.push(b),null,v=>v==='林川'?v:null);
        await parser.push(response.slice(0,i));
        await parser.push(response.slice(i));
        await parser.end();
        assert.equal(parser.social,suggestion,'split '+i);
        assert.deepEqual(sent,[{role:'char',text:'我来了',speaker:'林川'}]);
    }
});
test('malformed, duplicated or nonterminal social blocks never become normal bubbles or payments',async()=>{
    const valid='<social>'+suggestion+'</social>';
    for(const tail of [valid+valid,valid+'extra',valid.slice(0,-2),'<social>\n林川：<转账>300</转账>\n</social>']){
        const sent=[];
        const parser=createTagStreamParser(b=>sent.push(b),null,v=>v==='林川'?v:null);
        for (const ch of '林川：<msg>好的</msg>\n'+tail) await parser.push(ch);
        await parser.end();
        assert.equal(parser.social,'');
        assert.deepEqual(sent,[{role:'char',text:'好的',speaker:'林川'}]);
    }
});

test('default social preferences do not overwrite a saved opt-out, stale audience or different persona',()=>{
    const s=group(), d=direct();
    for(const r of [s,d])for(const field of ['socialEnabled','socialCreate','socialReceive','socialPersona','socialRoster'])delete r[field];
    assert.equal(Social.defaults(s,user).socialCreate,true);
    assert.equal(Social.defaults(d,user).socialReceive,true);
    for(const data of [{socialEnabled:false},{socialCreate:false},{socialRoster:['a']},{socialPersona:'old'},{sharePersona:'other'},{kind:'branch'}])
        assert.equal(Social.defaults({...s,...data},user),undefined);
    assert.equal(Social.defaults({...d,socialReceive:false},user),undefined);
    Object.assign(s,Social.defaults(s,user));
    const prepared=plan(s,d);
    assert.equal(prepared.routes[0].target,d);
    assert.equal(plan(s,{...d,socialReceive:false}).routes.some(r=>r.actors.length===1 && r.actors[0].profileId==='a'),false);
    assert.equal(Social.prepare(s,[s,d],{name:'other'},options),undefined);
    s.group.members.push({name:'later'});
    assert.equal(Social.consent(s,user),false);
});

test('one automatic social entry after the reaction in both orders, preserving edits, order flags and exports',()=>{
    const order=[{identifier:'sms_character',enabled:false},{identifier:'sms_format',enabled:true}];
    const record={socialRules:'旧自定义',settings:{prompts:[],prompt_order:[{order:structuredClone(order)},{order:structuredClone(order)}]}};
    const entry=Social.ensureEntry(record.settings,record);
    assert.equal(entry.content,'旧自定义');
    assert.equal(entry.name,'👥 自主社交');
    assert.equal(Social.enabled(record),true);
    Social.saveEntry(record,false,'手改内容');
    Social.ensureEntry(record.settings,record);
    assert.equal(Social.enabled({settings:structuredClone(record.settings)}),false);
    assert.equal(record.settings.prompts.length,1);
    assert.equal(entry.content,'手改内容');
    for(const g of record.settings.prompt_order){
        assert.equal(g.order[1].identifier,Social.ENTRY);
        assert.deepEqual(g.order.filter(r=>r.identifier!==Social.ENTRY),order);
    }
    Social.saveEntry(record,true,'');
    assert.equal(entry.content,Social.DEFAULT_SOCIAL_RULES);
    assert.doesNotMatch(entry.content,/<social>|可选目标/);
});

test('private social array requires the first speaker to be present, a real identity and an exact audience',()=>{
    const a=direct(),s=group();
    const p=plan(a,s);
    const send=(from,members=['林川','小满'])=>Social.deliveries(p,plan(a,s),JSON.stringify([{members,player:false,lines:[{from,text:'问问'}]}]));
    assert.equal(send('林川').items.length,1);
    assert.equal(send('小满').items.length,0);
    assert.equal(send('林川',['林川','其他人']).items.length,0);
    assert.equal(plan(a,{...s,mainChatId:'other'}),undefined);
    assert.equal(plan(a,{...s,socialEnabled:false}),undefined);
    assert.equal(Social.deliveries(p,p,'[]').items.length,0);
});

test('private trailing social translation and malformed nested tags never appear as primary SMS',async()=>{
    for(const tail of ['<social>[{"text":"Hey<i18n>好</i18n>"}]</social>','<social>\n<msg>泄露</msg>\n</social>','<social>[{']){
        const sent=[];
        const parser=createTagStreamParser(b=>sent.push(b));
        for(const ch of '<msg>正常</msg>\n'+tail)await parser.push(ch);
        await parser.end();
        assert.deepEqual(sent.map(b=>b.text),['正常']);
        assert.equal(!!parser.social,tail.includes('Hey'));
    }
});

const dmBody = '<私聊 对象="林川">\n<thinking>窗外在下雨。</thinking>\n<心理话>有点担心。</心理话>\n'+
    '<msg>Hey<i18n>嗨</i18n></msg>\n<表情>举手</表情>\n<ima>一把伞</ima>\n<voice>[happy] Hi<#0.2#></voice><i18n>你好</i18n>\n</私聊>';
const pairBody = '<互聊 成员="小满、林川">\n<心理话>小满：真好。</心理话>\n小满：<voice>快到啦</voice>\n林川：<表情>点头</表情>\n</互聊>';

test('private bubbles, readings and photo metadata never enter primary output across stream boundaries',async()=>{
    const rich=dmBody+'\n'+pairBody;
    const response='<thinking>\n<social>示例</social>\n</thinking>\n<心理话>公开</心理话>\n林川：<msg>到了</msg>\n<social>\n'+rich+'\n</social>';
    for(let i=0;i<response.length;i++){
        const sent=[];
        const parser=createTagStreamParser(b=>sent.push(b),null,v=>v==='林川'?v:null);
        for (const part of !i ? response : [response.slice(0,i),response.slice(i)]) await parser.push(part);
        await parser.end();
        assert.equal(parser.social,rich,'split '+i);
        assert.equal(parser.getThinking(),'<social>示例</social>');
        assert.equal(parser.getHeart(),'公开');
        assert.deepEqual(sent,[{role:'char',speaker:'林川',text:'到了'}]);
    }
    for (const trailer of ['<social>'+rich, '<social>'+rich+'</social>extra',rich,
        '<social>'+rich+'</social><social>'+rich+'</social>', '<social>'+dmBody+'<photo_memory id="1">秘密</photo_memory>']){
        const sent=[],photos=[];
        const parser=createTagStreamParser(b=>sent.push(b),(...x)=>photos.push(x));
        for(const piece of '<msg>公开</msg>\n'+trailer) await parser.push(piece);
        await parser.end();
        assert.equal(parser.social,'');
        assert.deepEqual([parser.getThinking(),parser.getHeart(),photos],['','',[]]);
        assert.deepEqual(sent,[{role:'char',text:'公开'}]);
    }
});

test('native private and peer envelopes reuse SMS types, translations, identity and per-window panels',async()=>{
    const s=group(), d=direct();
    s.socialCreate=true;
    d.group.members[0].name='阿川';
    const current=()=>plan(s,d);
    const read=raw=>Social.readDeliveries(current(),current,raw);
    const out=await read(dmBody+'\n'+pairBody+dmBody);
    assert.equal(out.skipped,1);
    const [dm,peers]=out.items;
    assert.equal(dm.route.target,d);
    assert.deepEqual(dm.messages.map(m=>m.role),['char','sticker','photo','voice']);
    assert.ok(dm.messages.every(m=>m.speaker==='阿川' && m.speakerId==='a' && m.ppLocal));
    assert.deepEqual(dm.messages.map(m=>m.text),['Hey','举手','一把伞','[happy] Hi<#0.2#>']);
    assert.equal(dm.messages[0].thinking,'窗外在下雨。');
    assert.equal(dm.messages[0].heart,'有点担心。');
    assert.ok(dm.messages.slice(1).every(m=>!m.thinking && !m.heart));
    assert.equal(peers.messages[0].heart,'小满：真好。');
    assert.deepEqual(peers.messages.map(m=>m.speakerId),['b','a']);
    d.group.translate=true;
    const translated=(await read(dmBody)).items[0].messages;
    assert.equal(translated[0].text,'Hey<i18n>嗨</i18n>');
    assert.equal(translated[3].text,'[happy] Hi<#0.2#><i18n>你好</i18n>');
    assert.deepEqual((await read('无')).items,[]);
});

test('illegal senders, control tags and invalid targets cannot open a chat or invalidate other recipients',async()=>{
    const s=group(),d=direct(); s.socialCreate=true;
    const current=()=>plan(s,d);
    for(const bad of ['<私聊 对象="陌生人"><msg>嗨</msg></私聊>',
        '<私聊 对象="林川">未加气泡</私聊>',
        '<私聊 对象="林川">小满：<msg>冒名</msg></私聊>',
        '<互聊 成员="林川、小满">叶：<msg>代用户</msg></互聊>',
        '<互聊 成员="林川、小满"><msg>匿名</msg></互聊>',
        '<互聊 成员="林川、小满">林川：<msg>正常</msg>\n别人：<voice>冒名</voice></互聊>',
        '<私聊 对象="小满"><转账>1</转账></私聊>',
        '<私聊 对象="林川"><msg>好</msg><电话>拨打</电话></私聊>']){
        const out=await Social.readDeliveries(current(),current,bad+dmBody);
        assert.equal(out.items.length,1,bad);
        assert.equal(out.skipped,1);
        assert.equal(out.items[0].messages[0].text,'Hey');
    }
    const p=current();
    const before=Social.readDeliveries(p,current,dmBody);
    d.messages.push({text:'临时改变'});
    assert.equal((await before)?.items.length || 0,0);
    const privatePlan=()=>plan(d,s);
    assert.equal((await Social.readDeliveries(privatePlan(),privatePlan,pairBody)).items.length,0);
});

test('generated non-JSON recipient tags preserve punctuation and an existing bound contact identity',async()=>{
    const s=group(), d=direct();
    s.group.members[0].name='O\'Neil、A&B';
    d.group=undefined;
    d.contactId='a';
    d.direct=false;
    const current=()=>plan(s,d);
    const opening='<私聊 对象="O\'Neil&#12289;A&amp;B">';
    assert.ok(current().prompt.includes(opening));
    const result=await Social.readDeliveries(current(),current,opening+'<voice>喂</voice></私聊>');
    assert.equal(result.items[0].route.target,d);
    assert.equal(result.items[0].messages[0].speakerId,'a');
});
