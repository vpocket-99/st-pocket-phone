import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as api from '../voice-api.js';
import * as rules from '../conversation.js';
import { createVoiceCache } from '../voice-cache.js';

test('legacy connections and empty voice keys are rejected without making a request', async t=>{
    const fetch=t.mock.method(globalThis,'fetch',async()=>{throw new Error('unexpected request');});
    const config={family:'elevenlabs',model:'eleven_multilingual_v2',url:'https://example.org'};
    for (const values of [{connection:'gateway',key:'ignored'},{connection:'device'},{connection:'custom', key:'   '}]) {
        await assert.rejects(api.fetchVoiceAudio({...config,...values},'Hi'),/API Key/);
    }
    assert.equal(fetch.mock.callCount(),0);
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
        assert.equal(request.credentials,'omit');
        assert.equal(request.redirect,'error');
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
    const deps={...rules,...api,createVoiceCache,getCurrentUserHandle:()=> 'owner', getStringHash:text=>text,Audio,window:{addEventListener(){}},document:{addEventListener(){}},
        fetchVoiceAudio:async (_,text)=>{sent.push(text);return new Blob(['test'],{type:'audio/mpeg'});}};
    const ui = new Function(...Object.keys(deps),src.slice(src.indexOf('const MODULE_NAME'),src.indexOf('jQuery(async () => {'))+`
        syncVoiceControls=()=>{};
        getSettings=()=>({voiceConnection:'custom'});
        voiceConfig=()=>({id:'minimax',family:'minimax',connection:'custom',model:'speech-2.8-hd'});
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
    ui.playSelectedVoice({...msg});
    await flush();
    ui.stopVoice();
    assert.equal(queue[1].onended,null);
    assert.equal(sent.join(''),msg.text);
});

test('MiniMax treats business errors on HTTP 200 as failures without cross-site retries or provider text', async t=>{
    const options={family:'minimax',connection:'custom',url:'https://api.minimax.cn/v1/t2a_v2/',key:'fake',model:'speech-2.8-hd'};
    for(const [code, hint] of [[2049,/密钥/],[2054,/Voice ID/],[1008,/余额/],[9999,/合成失败/]]){
        const mock=t.mock.method(globalThis,'fetch',async url=>{
            assert.equal(url,'https://api.minimax.cn/v1/t2a_v2');
            return Response.json({base_resp:{status_code:code,status_msg:'do not echo'},data:{audio:'494433'}});
        });
        await assert.rejects(api.fetchVoiceAudio(options,'Hi'),error=>{
            assert.match(error.message,hint);
            assert.match(error.message,new RegExp(code));
            assert.doesNotMatch(error.message,/echo/);
            return true;
        });
        assert.equal(mock.mock.callCount(),1);
        mock.mock.restore();
    }
});

function memoryStore() {
    const data = new Map();
    return {
        data, async read(key) { return data.get(key); },
        async write(key, bytes, type) { data.set(key, new Blob([bytes],{type})); },
        async remove(key) { data.delete(key); },
        async clear() { data.clear(); },
    };
}

test('concurrent taps, playback stop, recreated messages and reload all reuse the same paid segment', async () => {
    const store = memoryStore();
    const make = () => createVoiceCache('owner', s => s, store);
    const cache = make();
    const controller = new AbortController();
    const signal = new AbortController().signal;
    const audio = new Blob(['once'], {type:'audio/mpeg'});
    const delay = Promise.withResolvers();
    let calls = 0;
    const synthesize = () => { calls++; return delay.promise; };
    const one = cache.get('message', controller.signal, synthesize);
    const two = cache.get('message', signal, synthesize);
    await new Promise(r => setImmediate(r));
    assert.equal(calls, 1);
    controller.abort();
    const three = cache.get('message', signal, synthesize);
    delay.resolve(audio);
    assert.deepEqual(await Promise.all([one,two,three]), [audio,audio,audio]);
    assert.equal(await (await make().get('message',signal,synthesize)).text(),'once');
    assert.equal(calls,1);
    await cache.clear();
    assert.equal(store.data.size,0);
    assert.equal(await cache.get('message',signal,synthesize),audio);
    assert.equal(calls,2);
    await cache.remove('message');
    assert.equal(store.data.size,0);
    assert.equal(await cache.get('message',signal,synthesize),audio);
    assert.equal(calls,3);
});

test('cancel before synthesis, failed requests, and storage failure do not poison the cache', async ()=>{
    const store = memoryStore();
    const cache = createVoiceCache('test',s=>s,store);
    const signal = new AbortController().signal;
    const aborted = AbortSignal.abort();
    let calls = 0;
    const fail = async () => { calls++; throw new Error('interrupted'); };
    await assert.rejects(cache.get('a',aborted,fail),{name:'AbortError'});
    assert.equal(calls,0);
    await assert.rejects(cache.get('a',signal,fail),/interrupted/);
    assert.equal(store.data.size,0);
    store.read = store.write = async () => { throw new Error('private mode'); };
    const audio = new Blob(['sound'],{type:'audio/mpeg'});
    const ok = async () => { calls++; return audio; };
    assert.equal(await cache.get('a',signal,ok),audio);
    assert.equal(await cache.get('a',signal,fail),audio);
    assert.equal(calls,2);
});

test('clearing an in-flight clip cannot recreate a removed cache entry', async ()=>{
    const store=memoryStore();
    const cache=createVoiceCache('test',s=>s,store);
    const delay=Promise.withResolvers();
    const playing=cache.get('message',new AbortController().signal,()=>delay.promise);
    await new Promise(r=>setImmediate(r));
    await cache.clear();
    delay.resolve(new Blob(['stale'],{type:'audio/mpeg'}));
    await assert.rejects(playing,{name:'AbortError'});
    assert.equal(store.data.size,0);
});

test('MiniMax connectivity check never resends text, credentials or a billable POST',async t=>{
    const config={family:'minimax',connection:'custom',url:'https://api.minimax.cn',key:'mock',model:'model'};
    const requests=[];
    let reachable=true;
    t.mock.method(globalThis,'fetch',async (url,request)=>{
        requests.push({url,request});
        if(request.method==='POST'||!reachable) throw new TypeError('failed to fetch');
        return new Response(null,{status:404});
    });
    await assert.rejects(api.fetchVoiceAudio(config,'private script'),/可连接.*未自动重试/);
    reachable=false;
    await assert.rejects(api.fetchVoiceAudio(config,'private script'),/连不上MiniMax 中国站/);
    assert.deepEqual(requests.map(r=>r.request.method),['POST','HEAD','POST','HEAD']);
    for(const {url,request} of requests.filter(r=>r.request.method==='HEAD')){
        assert.equal(url,'https://api.minimax.cn/v1/t2a_v2');
        assert.equal(request.headers,undefined);
        assert.equal(request.body,undefined);
        assert.equal(request.credentials,'omit');
    }
    await assert.rejects(api.fetchVoiceAudio({...config,key:'mock\u200B'},'private script'),/异常字符/);
    assert.equal(requests.length,4);
});

test('server-specific speech controls survive only on compatible models',()=>{
    const text='【动作[softly]】[playfully] Hi [chuckles] (sighs) <#0.4#> Tom<i18n>【低声】你好</i18n>';
    const eleven=api.voiceScript(text,'elevenlabs','eleven_v4');
    assert.match(eleven.text,/\[playfully\] Hi \[chuckles\]/);
    assert.doesNotMatch(eleven.text,/softly|动作|sighs|<#|低声/);
    assert.equal(api.voiceScript(text,'elevenlabs','eleven_multilingual_v2').text,'Hi Tom');
    const msg='[whisper] Hello(chuckle)<#0.4#>there【压低声音】';
    const mini28=api.voiceScript(msg,'minimax','speech-2.8-turbo');
    assert.equal(mini28.emotion,undefined);
    assert.equal(mini28.text,'Hello(chuckle)<#0.4#>there');
    const mini26=api.voiceScript(msg,'minimax','speech-2.6-hd');
    assert.equal(mini26.emotion,'whisper');
    assert.doesNotMatch(mini26.text,/chuckle|压低声音|whisper/);
    assert.equal(api.voiceScript('【calm】早安','minimax','speech-2.8-hd').emotion,'calm');
    assert.equal(api.voiceScript('[fluent] hi','minimax','speech-02-hd').emotion,undefined);
});

test('round brackets keep only supported MiniMax sounds and leave dialogue intact',()=>{
    const raw='（低声【注释】）(leans in)Hi（chuckle）(sighs)<i18n>（叹气）你好</i18n>';
    assert.equal(api.voiceScript(raw,'minimax','speech-2.8-turbo').text,'Hi(chuckle)(sighs)');
    assert.equal(api.voiceScript(raw,'minimax','speech-2.6-hd').text,'Hi');
    assert.equal(api.voiceScript(raw,'elevenlabs','eleven_v3').text,'Hi');
    assert.equal(api.voiceScript('(happy)Hi','minimax','speech-2.8-hd').emotion,undefined);
    assert.equal(api.voiceScript('（softly）Hi','elevenlabs','eleven_v3').text,'Hi');
    assert.deepEqual([...api.voiceParts('x'.repeat(3999)+'(chuckle)')],['x'.repeat(3999),'(chuckle)']);
});
