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
