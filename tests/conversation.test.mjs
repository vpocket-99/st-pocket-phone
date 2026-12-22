import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneStamp, smsClock, asksForTime, createIdleReply, createTagStreamParser, isReply, messageContent, plainSpeech, randomBubbleGapMs, spokenLanguage, speechSegments, splitTranslation } from '../conversation.js';

async function parse(...chunks) {
    const messages = [];
    const parser = createTagStreamParser(b => messages.push(b));
    for (const chunk of chunks) await parser.push(chunk);
    assert.equal(await parser.end(), messages.length);
    return messages;
}

test('voice, photo and text arrive in order regardless of chunk boundaries', async () => {
    const reply = '<msg>are you there?</msg>語音訊息 <voice>[happy] Hi there</voice>\n照片 <ima>窗台上的橘猫</ima><msg>🥹</msg>';
    const expected = [{ role: 'char', text: 'are you there?' }, {role:'voice', text:'[happy] Hi there'}, {role:'photo', text:'窗台上的橘猫'}, {role:'char',text:'🥹'}];
    for (let i = 1; i < reply.length; i++) assert.deepEqual(await parse(reply.slice(0, i), reply.slice(i)), expected);
    assert.deepEqual(await parse(...reply), expected);
    assert.ok(expected.every(isReply));
    assert.deepEqual(await parse('<IMA>sunlight</IMA>'), [{role:'photo', text:'sunlight'}]);
    assert.deepEqual(await parse('<msg><voice>hey</voice></msg>'), [{role:'voice',text:'hey'}]);
});

test('no examples leak out of streamed thinking blocks', async () => {
    const msg = await parse('<think>\n<ima>example</ima>', '\n<voice>[sad] example</voice>', '</think>\n<msg>hi</msg>');
    assert.deepEqual(msg, [{role:'char', text:'hi'}]);
    assert.deepEqual(await parse('one\ntwo'), [{role:'char',text:'one'},{role:'char',text:'two'}]);
    assert.deepEqual(await parse('example <ima>sample</ima>\n<msg>hi</msg>'), msg);
});

test('spoken content, quoted image and multilingual transcript preserve visible text', async () => {
    const input = '<voice>[whispers] Hi (laughs) <#0.3#> friend<i18n>朋友你好</i18n></voice>\n<voice>two</voice>\n<voice>[excited] three</voice>';
    const result = await parse(input);
    assert.equal(result[0].text.includes('[whispers]'), true);
    assert.equal(plainSpeech(result[0].text), 'Hi friend<i18n>朋友你好</i18n>');
    assert.deepEqual(result[2], {role:'voice', text:'[excited] three'});
    assert.equal(spokenLanguage('你好', 'en'), 'zh-CN');
    assert.equal(messageContent({role:'user',text:'好可爱',quote:{user:'小夏',text:'[照片] 橘猫'}}),'小夏回复「[照片] 橘猫」：好可爱');
    assert.equal(messageContent({role:'user',text:'下一条'}),'下一条');
});

test('auto reply debounces, passes its own thread once and can be cancelled', t => {
    t.mock.timers.enable({apis:['Date','setTimeout']});
    const sends=[];
    const idle=createIdleReply(v=>sends.push(v));
    idle.start(5,'A');
    t.mock.timers.tick(4900);
    idle.start(5,'B');
    t.mock.timers.tick(4999);
    assert.deepEqual(sends,[]);
    t.mock.timers.tick(1);
    assert.deepEqual(sends,['B']);
    idle.start(3,'C');
    idle.cancel();
    t.mock.timers.tick(99999);
    assert.deepEqual(sends,['B']);
});

test('reply pacing scales with original text and caps long messages even across speakers', t => {
    t.mock.method(Math,'random',()=>0);
    const gap = (text, speaker = '甲') => randomBubbleGapMs({role:'char', text, speaker}, '甲');
    assert.equal(gap('嗯'),1250);
    assert.equal(gap('嗯','乙'),1600);
    assert.equal(gap('嗯<i18n>很长的翻译不参与计时</i18n>'),1250);
    assert.equal(gap('一二三四五六七八九十'),1950);
    assert.equal(gap('How are you?'),gap('你最近好吗'));
    assert.equal(gap('长'.repeat(1000)),3750);
    Math.random.mock.mockImplementation(()=>1-Number.EPSILON);
    assert.equal(gap('嗯'),2450);
    assert.equal(gap('长'.repeat(1000),'乙'),5750);
});

test('media uses its own pacing, independent of hidden descriptions and performance cues', t => {
    t.mock.method(Math,'random',()=>0);
    const text = '说明'.repeat(100);
    assert.equal(randomBubbleGapMs({role:'photo',text}),1900);
    assert.equal(randomBubbleGapMs({role:'sticker',text}),1100);
    assert.equal(randomBubbleGapMs({role:'char',payment:{},text}),2200);
    assert.equal(randomBubbleGapMs({role:'char',recall:'char',text}),1100);
    assert.equal(randomBubbleGapMs({role:'voice',text:'[whispers] 嗯 <i18n>翻译文字</i18n>'}),2150);
    Math.random.mock.mockImplementation(()=>1-Number.EPSILON);
    assert.equal(randomBubbleGapMs({role:'voice',text,speaker:'乙'},'甲'),5970);
});

test('long and multiline voice directions are hidden from playback, quotes and translations', async () => {
    const tag = '[The microphone softly picks up rain against the studio window, a very long direction\nfollowed by a breath and the scratch of a pencil]';
    const raw = tag + ' Good morning. <i18n>［轻声］早安。</i18n>';
    assert.equal(plainSpeech(raw), 'Good morning. <i18n> 早安。</i18n>');
    assert.equal(plainSpeech(tag+'[whisper] hey [laughs] there'),'hey there');
    assert.equal(messageContent({role:'voice',text:tag+' Good morning.'}),'[语音] Good morning.');
    assert.deepEqual(await parse('<voice>'+tag+'</voice>'), [{role:'voice',text:tag}]);
});

test('50 long voice messages survive mixed streaming without conversion or loss', async () => {
    const long = 'Are you still there? 早安。🌏'.repeat(900);
    const input = Array.from({length:50},(_,i)=>({role:'voice',text:`[happy] ${i} ${long}`}));
    const xml = input.map(m=>'<voice>'+m.text+'</voice>').join('');
    assert.deepEqual(await parse(...xml.match(/[\s\S]{1,799}/g)),input);
    for (const sample of [long,'无标点的长台词🌏'.repeat(4000), 'one\nsecond line! the end.']) {
        const parts=[...speechSegments(sample)];
        assert.equal(parts.join(''),sample);
        assert.ok(parts.every(p=>p.isWellFormed()));
    }
    assert.deepEqual(splitTranslation('first<i18n>第一句</i18n>then<i18n>第二句</i18n>last'),
        {original:'first\nthen\nlast',translation:'第一句\n第二句'});
});

test('Chinese sticker bubbles stream across every boundary, including a Markdown-escaped closing tag and nested text', async () => {
    const input = '<think>\n<表情>例子</表情></think>\n<表情>拉粑粑 \\</表情><msg>等等\n<表情> 偷看 </表情>嘿嘿</msg><voice>hi</voice><sticker>比心</sticker>';
    const expected = [
        {role:'sticker',text:'拉粑粑'}, {role:'char',text:'等等'},
        {role:'sticker',text:'偷看'}, {role:'char',text:'嘿嘿'},
        {role:'voice',text:'hi'}, {role:'sticker',text:'比心'},
    ];
    for (let i=1; i<input.length; i++) assert.deepEqual(await parse(input.slice(0,i),input.slice(i)),expected);
    assert.deepEqual(await parse(...input),expected);
    assert.ok(expected.every(isReply));
    assert.equal(messageContent({...expected[0], stickerUrl:'https://example.org/dog.jpg'}),'[表情] 拉粑粑');
    assert.deepEqual(await parse('<think>未闭合\n<表情>偷看</表情>'),[expected[2]]);
    assert.deepEqual(await parse('例子 <表情>跳过</表情>\n<msg>等等</msg>'),[expected[1]]);
});

test('a fictional inner voice stays separate from the reading, the conversation and nested tag examples', async () => {
    for (const tag of ['心理话','心里话']) {
        const out = [];
        const parser = createTagStreamParser(m => out.push(m));
        const text = '<thinking>解读</thinking><'+tag+'>其实\n<msg>不发</msg>\n我在等你。</'+tag+'><msg>好</msg>';
        for (const c of text) await parser.push(c);
        assert.equal(await parser.end(), 1);
        assert.equal(parser.getThinking(), '解读');
        assert.match(parser.getHeart(), /我在等你。/);
        assert.deepEqual(out, [{ role:'char', text:'好' }]);
    }
    assert.deepEqual(await parse('<心理话>没写完</心理'), []);
    assert.deepEqual(await parse('<心理话>我的心声\n<msg>晚安</msg>'), [{role:'char', text:'晚安'}]);
    assert.deepEqual(await parse('<心理话>留在心里</心理话>好。'), [{role:'char', text:'好。'}]);
});

test('text and fallback strip known voice controls only, keeping actual voice and literal parentheses',async()=>{
    const text='怒ってる。\n(laughs)<i18n>[sighs]生气了。</i18n>';
    assert.deepEqual(await parse('<msg>'+text+'</msg><msg>(laughs)</msg><voice>'+text+'</voice>'),[
        {role:'char',text:'怒ってる。<i18n>生气了。</i18n>'},{role:'voice',text}]);
    assert.deepEqual(await parse('[whispers]hi<#0.4#>there（chuckle）\n(sighs)'),[{role:'char',text:'hi there'}]);
    const normal='（笑）(Tokyo) [周六] [OK] (34岁) a(b) [链接](https://example.com)';
    assert.equal((await parse('<msg>'+normal+'</msg>'))[0].text,normal);
});

test('clock dates appear on the first visible row of each local day and times no more than every 15 minutes',()=>{
    const at=new Date(2026,0,1,0,2).getTime();
    const rows=[{ts:0},{ts:NaN},...[-3,0,7,14,15,25,32,289].map(n=>({ts:at+n*60000}))];
    const before=structuredClone(rows);
    const clock=smsClock(rows);
    assert.deepEqual([...clock.labels.values()],[
        '[2025-12-31 周三 23:59] ','[2026-01-01 周四 00:02] ','[00:17] ','[00:34] ','[04:51] ',
    ]);
    assert.equal(clock.dayLabel,'[2026-01-01 周四 00:02]');
    assert.equal(phoneStamp(clock.last+899999,clock.last),'');
    assert.equal(phoneStamp(clock.last+900000,clock.last),'[05:06]');
    assert.equal(phoneStamp(clock.last+60000,clock.last,true),'[04:52]');
    assert.equal(smsClock(rows.slice(-1)).dayLabel,'[2026-01-01 周四 04:51]');
    assert.deepEqual(rows,before);
});

test('asking the time opts into minute precision',()=>{
    for(const text of ['几点了','现在几点呀','现在的时间','@小季 現在幾點','What time is it?','今何時？','지금 몇 시야?']) assert.ok(asksForTime(text),text);
    for(const text of ['我回来啦','小季在吗','今天吃了什么']) assert.ok(!asksForTime(text),text);
});
