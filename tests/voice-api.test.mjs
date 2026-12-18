import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { speechRequest } from '../server/pocket-phone-voice.mjs';
import * as api from '../voice-api.js';
import * as rules from '../conversation.js';

test('same local connection, fixed provider paths, no caller URL, keys or extra fields forwarded', async t => {
    const sent = [];
    t.mock.method(globalThis,'fetch',async (url, request) => {
        assert.equal(url, '/api/plugins/pocket-phone-voice/speak');
        assert.equal(request.redirect, 'error');
        const body = JSON.parse(request.body);
        assert.deepEqual(Object.keys(body).sort(), ['family','model','text','voiceId']);
        sent.push(speechRequest({...body, url:'https://example.org', key:'ignored'}));
        return new Response('audio',{headers:{'Content-Type':'audio/mpeg'}});
    });
    for (const [family,model] of [['elevenlabs','eleven_multilingual_v2'],['minimax','speech-2.8-hd']]) {
        await api.fetchVoiceAudio({connection:'gateway',family,model,url:'https://example.org',key:'ignored'},'Hi',null,null,()=>({}));
    }
    assert.equal(sent[0].url,'https://api.aiproxy.7verse.ai/elevenlabs/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb/stream');
    assert.deepEqual(sent[0].body,{text:'Hi',model_id:'eleven_multilingual_v2'});
    assert.equal(sent[1].url,'https://api.aiproxy.7verse.ai/openrouter/api/v1/audio/speech');
    assert.deepEqual(sent[1].body,{input:'Hi',model:'minimax/speech-2.8-hd',voice:'English_expressive_narrator',response_format:'mp3'});
    for (const obj of [{family:'other'},{voiceId:'../../bad'},{model:'eleven_v3'},{text:''}]) {
        assert.equal(speechRequest({family:'minimax',model:'speech-2.8-hd',voiceId:'speaker',text:'test',...obj}),null);
    }
});

test('preserve the whole script and speaker cues, never read translation or directions', () => {
    const long = '一段话😂'.repeat(25000);
    const raw = '[happy]['+'A long stage direction '.repeat(1000)+']'+long+'<i18n>Translation</i18n>';
    const mini = api.voiceScript(raw,'minimax','speech-2.8-hd');
    assert.equal(mini.emotion,'happy');
    assert.equal(mini.text,long);
    assert.equal(api.voiceScript(raw,'elevenlabs','eleven_multilingual_v2').text,long);
    const v3 = api.voiceScript('[laughs]'+raw,'elevenlabs','eleven_v3');
    assert.ok(v3.text.startsWith('[laughs]') && v3.text.endsWith(long));
    const chunks = [...api.voiceParts(v3.text)];
    assert.ok(chunks.length>20 && chunks.every(t=>t.isWellFormed()));
    assert.equal(chunks.join(''),v3.text);
});

test('a legacy ID never leaks into a different provider', () => {
    const c={voiceId:'character',activeVoiceProviderId:'minimax'};
    assert.equal(api.resolveVoiceId(c,'minimax'),'character');
    assert.equal(api.resolveVoiceId(c,'elevenlabs'),'');
    assert.equal(api.resolveVoiceId({...c,voiceElevenLabs:'b'},'elevenlabs'),'b');
});

test('manual providers use their own native request and decode MiniMax MP3 hex',async t=>{
    const calls=[];
    t.mock.method(globalThis,'fetch',async (url, request)=>{
        calls.push([url,request.headers,JSON.parse(request.body)]);
        return url.includes('t2a')?Response.json({data:{audio:'494433'}}):new Response('audio',{headers:{'Content-Type':'audio/mpeg'}});
    });
    for(const family of ['minimax','elevenlabs']){
        const audio=await api.fetchVoiceAudio({family,connection:'custom',url:'https://example.org/v1',key:'sample',model:'model'},'Hi','happy');
        if(family==='minimax') assert.equal(await audio.text(),'ID3');
    }
    assert.equal(calls[0][0],'https://example.org/v1/t2a_v2');
    assert.equal(calls[0][2].voice_setting.emotion,'happy');
    assert.equal(calls[1][1]['xi-api-key'],'sample');
    assert.ok(!calls[1][1].Authorization);
});

test('remote playback pauses, resumes, replays without another request, and cancels on exit',async () => {
    const src=readFileSync(new URL('../index.js',import.meta.url),'utf8');
    const queue=[], sent=[];
    class Audio {
        constructor(){ queue.push(this); }
        play(){this.paused=false;return Promise.resolve();}
        pause(){this.paused=true;}
        removeAttribute(){}
    }
    const deps={...rules,...api,Audio,window:{addEventListener(){}},document:{addEventListener(){}},
        fetchVoiceAudio:async (_,text)=>{sent.push(text);return new Blob(['test']);}};
    const ui = new Function(...Object.keys(deps),src.slice(src.indexOf('const MODULE_NAME'),src.indexOf('jQuery(async () => {'))+`
        syncVoiceControls=()=>{};
        getSettings=()=>({voiceConnection:'gateway'});
        voiceConfig=()=>({id:'minimax',family:'minimax',connection:'gateway',model:'speech-2.8-hd'});
        return {playSelectedVoice,stopVoice};
    `)(...Object.values(deps));
    const flush=()=>new Promise(resolve=>setImmediate(resolve));
    const msg={role:'voice',text:'Hello. '.repeat(950).trim()};
    ui.playSelectedVoice(msg);
    await flush();
    ui.playSelectedVoice(msg);
    assert.equal(queue[0].paused,true);
    ui.playSelectedVoice(msg);
    assert.equal(queue[0].paused,false);
    while (queue[0].onended) await queue[0].onended();
    assert.equal(sent.join(''),msg.text);
    ui.playSelectedVoice(msg);
    await flush();
    ui.stopVoice();
    assert.equal(queue[1].onended,null);
    assert.equal(sent.join(''),msg.text);
});
