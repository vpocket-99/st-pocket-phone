import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIdleReply, createTagStreamParser, isReply, messageContent, plainSpeech, randomBubbleGapMs, spokenLanguage, speechSegments, splitTranslation } from '../conversation.js';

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

test('the requested interval includes both 200ms and 2000ms', t => {
    t.mock.method(Math,'random',()=>0);
    assert.equal(randomBubbleGapMs(),200);
    Math.random.mock.mockImplementation(()=>1-Number.EPSILON);
    assert.equal(randomBubbleGapMs(),2000);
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
