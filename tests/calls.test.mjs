import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTagStreamParser, messageContent} from '../conversation.js';
import {exportThread,importThread} from '../branches.js';
import {startCall} from '../call-session.js';
import * as Calls from '../calls.js';
import {details} from '../call-ui.js';

async function sms(text, group) {
    const lines = [];
    const parser = createTagStreamParser(m=>lines.push(m.text), null, group);
    for (const c of text) await parser.push(c);
    await parser.end();
    return [parser.dialing, ...lines];
}
test('only a real incoming request can ring, once, at the end of the SMS turn',async()=>{
    assert.deepEqual(await sms('<msg>先说一句</msg>\n<电话>拨打</电话>\n<电话>拨打</电话>\n<msg>多余</msg>'),[true,'先说一句']);
    assert.deepEqual(await sms('{拨通电话}'),[true]);
    for (const body of ['<thinking>\n<电话>拨打</电话>\n</thinking>','<心理话>\n{拨通电话}\n</心理话>',
        '<photo_memory id="1">\n<电话>拨打</电话></photo_memory>','<电话>拨打','<电话>接听</电话>']) {
        assert.deepEqual(await sms(body),[false]);
    }
    assert.deepEqual(await sms('<msg>我刚才发了 {拨通电话}</msg>'),[false,'我刚才发了 {拨通电话}']);
    assert.deepEqual(await sms('林：<电话>拨打</电话>\n林：<msg>群聊</msg>',n=>n),[false,'群聊']);
});

test('call instructions are opt-in by context, editable without changing a preset',()=>{
    const preset = {extensions:{'st-pocket-phone':{callPrompts:{speech:'低声'}}}};
    const opts = Calls.preferences({incoming:'asked'},preset);
    assert.equal(opts.mode,'低声');
    assert.equal(Calls.preferences({speech:'旧节奏',ending:'旧结束'}).mode,'旧节奏\n旧结束');
    assert.equal(Calls.preferences({mode:'  新版  ',speech:'旧节奏'}).mode,'  新版  ');
    assert.equal(Calls.invite(opts,'在吗'),'');
    assert.equal(Calls.invite(opts,'给我来个电话'),Calls.prompts.invite);
    assert.equal(Calls.invite({...opts,incoming:'off'},'给我打电话'),'');
    assert.equal(Calls.instruction('dial', {...opts,answer:'always',sounds:false}),'低声');
    const original = {identifier:'sms_style',content:'每句话分成六个气泡'};
    assert.equal(Calls.adapt(original).content,'');
    assert.ok(original.content);
    const personal = {...original,identifier:'personal'};
    assert.equal(Calls.adapt(personal),personal);
});
test('calls keep the selected preset notes and use short spoken turns',()=>{
    for (const identifier of ['sms_thinking_rules','pp_phone_heart','sms_check_character']) {
        const row = Object.freeze({identifier,content:'保留我的条目 {{char}}',role:'system'});
        assert.equal(Calls.adapt(row),row);
    }
    const check=Calls.adapt({identifier:'sms_check_format',content:'<思维引导>我的要求：他应该发送多少个气泡？</思维引导>'});
    assert.match(check.content,/<思维引导>我的要求：.*接话.*<\/思维引导>/);
    const prompt=Calls.instruction('talk',Calls.preferences());
    assert.equal(prompt,Calls.prompts.mode+'\n\n'+Calls.prompts.ambient);
    for (const kind of ['dial','accept']) assert.equal(Calls.instruction(kind,Calls.preferences()),prompt);
    assert.doesNotMatch(prompt,/简短解读|<thinking>|<心理话>/);
    assert.equal(Calls.instruction('talk',Calls.preferences({mode:'慢些',sounds:false})),'慢些');
    assert.match(Calls.adapt({identifier:'pp_phone_multilang'}).content,/{{Language}}[\s\S]*<通话>原文<i18n>中文译文<\/i18n><\/通话>/);
});
test('sound instructions are purely additive and no call outcome is prescribed',()=>{
    const opts = Calls.preferences();
    const muted = {...opts,sounds:false};
    for (const kind of ['dial','accept','talk']) {
        const off = Calls.instruction(kind,muted);
        const on = Calls.instruction(kind,opts);
        assert.doesNotMatch(off,/声音|环境音|音效|旁白/);
        assert.equal(on,off+'\n\n'+Calls.prompts.ambient);
    }
    assert.equal(Calls.instruction('follow',opts),'');
    const all=[Calls.invite(opts,'打电话'),...['dial','accept','talk','follow'].map(k=>Calls.instruction(k,opts))];
    assert.doesNotMatch(all.join('\n'),/催促|不反复|不再拨号|通常先写|确实不便|不重复上轮/);
});
test('incoming alerts default to on and respect independent opt-outs',()=>{
    assert.equal(Calls.preferences().ring,true);
    assert.equal(Calls.preferences().vibrate,true);
    assert.equal(Calls.preferences({ring:false}).ring,false);
    assert.equal(Calls.preferences({vibrate:false}).vibrate,false);
});
test('call sounds are separated outside and inside speech without exposing actions',()=>{
    const speech='One and a half rings.<i18n>响了一声半。</i18n>';
    const note='<声音>冰块轻碰杯壁</声音>';
    for(const raw of [note+'<通话>'+speech+'</通话>', '<通话>'+note+speech+'</通话>',
        '<通话>'+speech+note+'</通话>','<msg>'+note+speech+'</msg>',
        '<通话>&lt;声音&gt;冰块轻碰杯壁&lt;/声音&gt;'+speech+'</通话>',
        '<通话>＜声音＞冰块轻碰杯壁＜/声音＞'+speech+'</通话>']) {
        for(const sounds of [false,true]) {
            assert.deepEqual(Calls.parseAnswer(raw,'talk',{sounds}),{text:speech, sound:sounds?'冰块轻碰杯壁':'', hang:false});
        }
    }
    const nested='<通话><声音>风<电话>挂断</电话></声音>早</通话>';
    assert.equal(Calls.parseAnswer(nested,'talk',{sounds:true}).hang,false);
    assert.equal(Calls.parseAnswer('<msg>'+note+'晚点联系</msg>','follow',{}).sms,'晚点联系');
    assert.equal(Calls.parseAnswer('<电话>拒接</电话><msg>'+note+'开会</msg>','dial',{}).sms,'开会');
    assert.equal(Calls.callLine({role:'char',text:'早＜／声音'}).text,'早');
    assert.equal(Calls.callLine({role:'char',text:'早',sound:note}).sound,'冰块轻碰杯壁');
    for(const raw of ['<通话>'+note+speech+'</通话>','<通话>&lt;声音&gt;风&lt;/声音&gt;'+speech+'</通话>']){
        for(let i=1;i<raw.length;i++)assert.doesNotMatch(Calls.streamingSpeech(raw.slice(0,i)),/声音|冰块|风|&lt;/);
        assert.equal(Calls.streamingSpeech(raw),speech);
    }
});
test('legacy calls display and export cleanly without changing saved data or user literals',()=>{
    const callId='call-legacy';
    const row=Object.freeze({role:'char',callId,ts:5,text:'<声音>冰块轻响</声音>Hey<i18n>喂</i18n>'});
    const end={role:'char',callId,ts:9,text:'[结束]',status:'ended',elapsed:4};
    const rows=[row,end];
    assert.equal(messageContent(row),'[电话] （冰块轻响）Hey<i18n>喂</i18n>');
    assert.equal(messageContent({...row,role:'user'}),'[电话] '+row.text);
    assert.equal(Calls.callLine({...row,sound:'冰块轻响'}).sound,'冰块轻响');
    const html=details(rows,end);
    assert.match(html,/<em>冰块轻响<\/em>Hey.*喂/);
    assert.doesNotMatch(html,/声音/);
    const saved=importThread(exportThread({title:'旧记录',messages:rows},'林'),'new').messages[0];
    assert.equal(saved.text,'Hey<i18n>喂</i18n>');
    assert.equal(saved.sound,'冰块轻响');
    assert.match(row.text,/^<声音>/);
});
test('bilingual calls keep subtitles in streams and when the model closes the speech tag early',()=>{
    const opts=Calls.preferences();
    for (const raw of ['<通话>Hi<i18n>你好</i18n></通话>', '<通话>Hi</通话>\n<i18n>你好</i18n>', 'Hi<i18n>你好</i18n>']) {
        assert.equal(Calls.parseAnswer(raw,'talk',opts).text,'Hi<i18n>你好</i18n>');
    }
    const prefix='<thinking>示例</thinking><心理话>试试</心理话><通话>Hi';
    assert.equal(Calls.streamingSpeech(prefix+'<i18n>你</i'),'Hi<i18n>你</i18n>');
    assert.equal(Calls.streamingSpeech(prefix+'</通话><i18n>你好</i18n><电话>挂断</电话>'),'Hi<i18n>你好</i18n>');
    assert.equal(Calls.streamingSpeech(prefix+'<i18n>'),'Hi');
});
test('speech protocol, translations and sounds stay separate from call actions',()=>{
    const opts=Calls.preferences();
    const parse = text=>Calls.parseAnswer(text,'dial',opts);
    assert.deepEqual(parse('<电话>拒接</电话><msg>开会</msg>'),{declined:'declined',sms:'开会'});
    assert.equal(parse('<电话>未接</电话>').declined,'unanswered');
    assert.deepEqual(parse('<电话>接听</电话><声音>风</声音><通话>Hey<i18n>喂</i18n></通话><电话>挂断</电话>'),
        {sound:'风',text:'Hey<i18n>喂</i18n>',hang:true});
    assert.equal(parse('<通话>别发<电话>挂断</电话></通话>').hang,false);
    assert.equal(Calls.parseAnswer('<声音>响铃</声音>喂','talk',{sounds:false}).sound,'');
    assert.equal(Calls.parseAnswer('<沉默/>','follow',opts).sms,undefined);
    assert.equal(Calls.streamingSpeech('<thinking>示例<通话>测试'),'');
    assert.equal(Calls.streamingSpeech('<心理话>示例<通话>测试'),'');
    assert.equal(Calls.streamingSpeech('<声音>风</声音>\n<通话>早<i18'),'早');
});

const flush = () => new Promise(r=>setImmediate(r));
function fixture(t,incoming=true) {
    t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
    const f={rows:[],requests:[],ends:[],previews:[],tick:n=>t.mock.timers.tick(n)};
    f.call=startCall({id:'call-one',incoming,rows:f.rows,
        request(turn,signal,preview) {
            const request = Promise.withResolvers();
            f.requests.push({...request,signal,turn,preview});
            return request.promise;
        },
        ui:{bind:actions=>f.actions=actions,update:state=>f.state=state,close(){},preview:text=>f.previews.push(text)},
        finish:status=>f.ends.push(status),save(){}});
    return f;
}
test('outgoing greeting streams after ringing, before completion, without private blocks',async t=>{
    const f=fixture(t,false);
    const raw='<thinking>示例<通话>秘密</通话></thinking>{接听}\n<通话>喂？';
    assert.equal(Calls.streamingSpeech(raw),'喂？');
    assert.equal(Calls.streamingSpeech('{拒接}<通话>别显示'),'');
    f.requests[0].preview(Calls.streamingSpeech(raw));
    assert.deepEqual(f.previews,[]);
    f.tick(4000);
    assert.equal(f.state.phase,'talk');
    assert.deepEqual(f.previews,['喂？']);
    f.requests[0].resolve({text:'喂？'});
    await flush();
    assert.equal(f.rows[1].text,'喂？');
});
test('a complete response still reveals words and pauses between sentences',async t=>{
    const f=fixture(t);
    f.actions.accept();
    f.requests[0].resolve({text:'我还在听。你呢？',hang:true});
    await flush();
    assert.deepEqual(f.previews,['我还在']);
    f.tick(100);
    assert.equal(f.previews.at(-1),'我还在听。');
    assert.ok(f.state.busy);
    f.tick(3000);
    assert.equal(f.previews.at(-1),'我还在听。\n你呢？');
    assert.equal(f.state.phase,'ending');
    assert.equal(f.rows[1].text,'我还在听。你呢？');
    assert.equal(details(f.rows,f.rows[1]).match(/pp-cue peer/g).length,2);
});
test('barge-in during a gap drops queued lines and a queued hangup',async t=>{
    const f=fixture(t);
    f.actions.accept();
    f.requests[0].preview('Hi<i18n>你好</i18n>\nBye');
    f.requests[0].resolve({text:'Hi<i18n>你好</i18n>\nBye',hang:true});
    await flush();
    f.tick(500);
    f.actions.speak('等等');
    f.tick(10000);
    assert.deepEqual(f.previews,['Hi<i18n>你好</i18n>']);
    assert.deepEqual(f.rows.slice(1).map(m=>m.text),['Hi<i18n>你好</i18n>','等等']);
    assert.equal(f.state.phase,'talk');
});
test('time spent waiting for the next streamed line counts toward the gap',t=>{
    const f=fixture(t);
    f.actions.accept();
    f.requests[0].preview('嗯');
    f.tick(5000);
    f.requests[0].preview('嗯\n在听');
    f.tick(1);
    assert.equal(f.previews.at(-1),'嗯\n在听');
});
test('no generation for timeout or decline and no repeated accept',t=>{
    const f=fixture(t);
    f.tick(30000);
    f.actions.accept();
    assert.deepEqual(f.ends,['missed']);
    assert.equal(f.requests.length,0);
});
test('cancel invalidates pending dial and never receives a late answer',async t=>{
    const f=fixture(t,false);
    f.actions.hang();
    f.requests[0].resolve({text:'迟到'});
    await flush(); f.tick(4000);
    assert.ok(f.requests[0].signal.aborted);
    assert.deepEqual(f.ends,['cancelled']);
    assert.equal(f.rows.length,2);
});
test('dial decision and greeting use a single request, timer counts connected time',async t=>{
    const f=fixture(t,false);
    f.requests[0].resolve({text:'喂'});
    await flush(); f.tick(4000);
    assert.equal(f.state.phase,'talk');
    assert.equal(f.requests.length,1);
    f.tick(9000); f.actions.hang();
    assert.ok(f.rows.at(-1).elapsed>=9000 && f.rows.at(-1).elapsed<11000);
    assert.equal(f.rows[1].text,'喂');
});
test('dial refusal can deliver one real SMS outside the call',async t=>{
    const f=fixture(t,false);
    f.requests[0].resolve({declined:'declined',sms:'一会儿回你'});
    await flush(); f.tick(4000);
    assert.equal(f.rows[1].status,'declined');
    assert.equal(f.rows[2].callId,undefined);
});
test('interrupt keeps only visible words, ignores late deltas and avoids duplicated input on retry',async t=>{
    const f=fixture(t);
    const a=f.actions;
    a.accept(); a.accept();
    assert.equal(f.requests.length,1);
    f.requests[0].preview('喂');
    a.speak('等下');
    f.requests[0].preview('晚到');
    f.requests[0].resolve({text:'晚到'});
    f.requests[1].reject(Error('network'));
    await flush();
    assert.ok(f.state.error);
    a.retry();
    f.requests[2].resolve({text:'好',heart:'秘密'});
    await flush();
    assert.deepEqual(f.rows.slice(1).map(m=>m.text),['喂','等下','好']);
    a.roll();
    f.requests[3].resolve({text:'嗯'});
    await flush();
    a.pause();
    f.requests[4].resolve({text:'回头聊',hang:true});
    await flush(); f.tick(6000);
    assert.deepEqual(f.ends,['hung']);
    assert.deepEqual(f.rows.slice(1,-1).map(m=>m.text),['喂','等下','嗯','[沉默，没有说话]','回头聊']);
});
test('portable records preserve call turns and exclude secrets. Reopening recovers an interrupted call once',async t=>{
    const f=fixture(t);
    f.actions.accept();
    f.requests[0].resolve({text:'明天见',sound:'风声',heart:'秘密'});
    await flush();
    f.rows[1].apiKey='do not export';
    const json=exportThread({title:'测试',messages:f.rows},'林');
    assert.doesNotMatch(JSON.stringify(json),/do not export/);
    const rows=importThread(json,'new').messages;
    assert.equal(rows.at(-1).status,'interrupted');
    assert.equal(Calls.recover(rows),false);
    assert.equal(messageContent(rows[1]),'[电话] （风声）明天见');
    assert.match(details(rows,rows.at(-1)),/秘密/);
    assert.equal(f.rows.length,2);
    f.call.interrupt();
    assert.deepEqual(f.ends,['interrupted']);
});

test('reading page shows speaker times, translation and optional notes, not internal markers',()=>{
    const callId='call-reading';
    const rows=[
        {callId, ts:1000, connected:3000, callStart:true, text:'[内部标记]',heart:'还醒着吗'},
        {callId, ts:4000, role:'char', text:'Hi<i18n>你好</i18n>', sound:'晚风',thinking:'测试思考',heart:'这一轮的心声'},
        {callId, ts:68000, role:'user',text:'<script>示例</script>'},
        {callId:'another', ts:68002, role:'user',text:'其他通话'},
        {callId,ts:75000,elapsed:72000,status:'ended',incoming:true},
    ];
    const html=details(rows,rows.at(-1),{name:'甲<乙'});
    assert.match(html,/甲&lt;乙/);
    assert.match(html,/00:01[\s\S]*测试思考[\s\S]*这一轮的心声[\s\S]*晚风[\s\S]*Hi[\s\S]*你好[\s\S]*01:05/);
    assert.match(html,/还醒着吗/);
    assert.match(html,/class="pp-call-translation" lang="zh-CN">你好/);
    assert.match(html,/思考<\/summary>测试思考/);
    assert.doesNotMatch(html,/解读|<small>/);
    assert.doesNotMatch(html,/内部标记|其他通话|<script>|pp-modal/);
    for (const action of ['back','redial','jump','delete','confirm','cancel']) assert.ok(html.includes('data-log="'+action+'"'));
});

test('only a final standalone dial in visible SMS triggers an incoming call',async()=>{
    assert.deepEqual(await sms('{拨号}'),[true]);
    assert.deepEqual(await sms('<msg>等等</msg>\r\n{拨号}'),[true,'等等']);
    assert.deepEqual(await sms('等等\n{拨号}'),[true,'等等']);
    assert.deepEqual(await sms('<msg>示例\n{拨号}\n结束</msg>'),[false,'示例\n{拨号}\n结束']);
    for (const raw of ['<thinking>\n{拨号}\n</thinking>','<心理话>\n{拨号}\n</心理话>',
        '<photo_memory id="1">\n{拨号}\n</photo_memory>', '<msg>说话\n{拨号}', '{拨号}\n<msg>后来</msg>',
        '示例 {拨号}','<msg>示例</msg>{拨号}','<通话>示例\n{拨号}</通话>']) {
        assert.equal((await sms(raw))[0],false,raw);
    }
    assert.deepEqual(await sms('林：<msg>好</msg>\n{拨号}',n=>n),[false,'好']);
    assert.deepEqual(await sms('<沉默/>'),[false]);
});

test('phone actions only take effect at the boundary and retain old XML compatibility',()=>{
    const opts=Calls.preferences();
    const parse=raw=>Calls.parseAnswer(raw,'dial',opts);
    assert.deepEqual(parse('{接听}\n<通话>喂</通话>'),parse('<电话>接听</电话><通话>喂</通话>'));
    assert.deepEqual(parse('{拒接}\n<msg>稍等</msg>'),{declined:'declined',sms:'稍等'});
    assert.equal(parse('{未接}').declined,'unanswered');
    assert.equal(parse('<通话>晚安</通话>\n{挂断}').hang,true);
    assert.equal(parse('{挂断}').hang,true);
    for(const raw of ['<通话>他说{挂断}</通话>', '<声音>远处传来{挂断}</声音><通话>嗯</通话>',
        '<通话>Go<i18n>{挂断}</i18n></通话>', '<通话>未闭合\n{挂断}', '<通话>晚安</通话>\n{挂断}\n<通话>等等</通话>']){
        assert.equal(parse(raw).hang,false,raw);
    }
    assert.equal(parse('<通话>{拒接}</通话>').declined,undefined);
});

test('stream, stored reply, reader and export preserve bilingual paragraphs in order',()=>{
    const first='Hi.<i18n>喂。</i18n>', second='Where?<i18n>哪儿？</i18n>';
    const raw='<通话>'+first+'</通话>\n<通话>'+second+'</通话>\n{挂断}';
    const text=first+'\n'+second;
    assert.equal(Calls.parseAnswer(raw,'talk',Calls.preferences()).text,text);
    assert.equal(Calls.streamingSpeech(raw),text);
    for (let i=1;i<raw.length;i++) assert.doesNotMatch(Calls.streamingSpeech(raw.slice(0,i)),/通话|挂断|\{/);
    const callId='call-mixed', row=Object.freeze({callId,role:'char',text:'{接听}\n'+raw,ts:2});
    const end={callId,role:'char',text:'[结束]',status:'ended',ts:3,elapsed:1};
    assert.equal(messageContent(row),'[电话] '+text);
    assert.equal(messageContent({...row,role:'user'}),'[电话] '+row.text);
    const data=importThread(exportThread({title:'旧通话',messages:[row,end]},'林'),'new').messages;
    assert.equal(data[0].text,text);
    const html=details(data,end);
    assert.match(html,/Hi\.[\s\S]*喂。[\s\S]*Where\?[\s\S]*哪儿？/);
    assert.doesNotMatch(html,/\{接听\}|\{挂断\}|&lt;通话/);
});
