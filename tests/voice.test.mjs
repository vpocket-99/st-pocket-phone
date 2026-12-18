import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as rules from '../conversation.js';

test('play through long speech and pause across an utterance boundary, skip instructions and translation', () => {
    const src = readFileSync(new URL('../index.js',import.meta.url),'utf8');
    const queue=[];
    class Utterance { constructor(text) { this.text=text; } }
    const synth={getVoices:()=>[],cancel(){},pause(){},resume(){},speak:part=>queue.push(part)};
    const stub={speechSynthesis:synth, SpeechSynthesisUtterance:Utterance,addEventListener(){}};
    const load=new Function('window','document','SpeechSynthesisUtterance',...Object.keys(rules),
        src.slice(src.indexOf('const MODULE_NAME'),src.indexOf('jQuery(async () => {'))+`
        getCharPhoneLanguage=()=>'en';syncVoiceControls=()=>{};
        return {playVoice,stopVoice,active:()=>!!voicePlayback,renderMedia,expandedMedia};
        `);
    const ui=load(stub,stub,Utterance,...Object.values(rules));
    const spoken="Good morning! A long recording for you. ".repeat(1000).trim();
    const tag='['+'audio cue '.repeat(600)+']';
    const translation='早上好。'.repeat(1000);
    const m={role:'voice',text:tag+spoken+'<i18n>'+translation+'</i18n>'};
    ui.expandedMedia.add(m);
    const html=ui.renderMedia(m);
    assert.ok(html.includes(spoken)&&html.includes(translation)&&!html.includes(tag));
    ui.playVoice(m);
    ui.playVoice(m);
    queue[0].onend();
    assert.equal(queue.length,1);
    ui.playVoice(m);
    for(let i=1;i<queue.length;i++)queue[i].onend();
    assert.equal(queue.map(q=>q.text).join(''),spoken);
    assert.equal(ui.active(),false);
    ui.playVoice(m);
    const count=queue.length;
    ui.stopVoice();
    queue.at(-1).onend();
    assert.equal(queue.length,count);
});

test('transcripts hide all voice annotations in both languages, even if no words remain',()=>{
    const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');
    const host={addEventListener(){}};
    const ui=new Function('window','document',...Object.keys(rules),
        src.slice(src.indexOf('const MODULE_NAME'),src.indexOf('jQuery(async () => {'))+
        'return {renderMedia,expandedMedia}')(host,host,...Object.values(rules));
    const render=(text,role='voice')=>{
        const m={role,text};
        ui.expandedMedia.add(m);
        const html=ui.renderMedia(m);
        assert.equal(m.text,text);
        return html;
    };
    const html=render('[softly] Hi【stage-note\n[chuckles]】(laughs)<#0.3#> Kate<i18n>【压低声音】［笑］你好[动作]朋友</i18n>');
    assert.match(html,/Hi Kate/);
    assert.match(html,/你好 朋友/);
    assert.doesNotMatch(html,/softly|stage-note|laughs|chuckles|0\.3|压低声音|动作|笑|【|】|［|］|\[|\]/);
    assert.doesNotMatch(render('【笑】[laughs]<i18n>[动作]【轻笑】</i18n>'),/笑|动作|laughs/);
    assert.equal(rules.messageContent({role:'voice',text:'[laughs]【轻声】'}),'[语音]');
    const mixed=render('（轻声 [whisper]）Hi (leans\ncloser) Kate<i18n>(softly)你好（动作【深呼吸】）朋友</i18n>');
    assert.match(mixed,/Hi Kate/);
    assert.match(mixed,/你好 朋友/);
    assert.doesNotMatch(mixed,/[（）()]|轻声|whisper|leans|closer|softly|动作|深呼吸/);
    assert.match(render('（叹气）<i18n>(softly)</i18n>'),/>无台词</);
    assert.match(render('【照片说明】[保留]（原样）(ok)','photo'),/【照片说明】\[保留\]（原样）\(ok\)/);
    assert.equal(rules.messageContent({role:'char',text:'（原样）(ok)'}),'（原样）(ok)');
});
