import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerSpeechRoutes } from '../server/pocket-phone-speech.mjs';
import { checkElevenVoices, fetchVoiceAudio, fetchVoiceModels, voicePluginOrigin } from '../voice-api.js';

const origin='https://speech.example.org';
const relayHeaders={'X-CSRF-Token':'mock-session'};
const native={connection:'custom',family:'elevenlabs',model:'eleven_multilingual_v2',
    key:'mock-token',url:origin+'/elevenlabs',voiceId:'demo_id',relayHeaders};

function routeTest(t,request) {
    const routes=new Map();
    const register=(url,fn)=>routes.set('/api/plugins/pocket-phone-speech'+url,fn);
    registerSpeechRoutes({get:register,post:register},origin,request);
    return t.mock.method(globalThis,'fetch',async (path,opts)=>{
        const h=new Headers(opts.headers);
        assert.equal(opts.credentials,'same-origin');
        assert.equal(opts.redirect,'error');
        assert.equal(h.has('Authorization'),false);
        if(opts.body){
            assert.equal(h.get('x-csrf-token'),'mock-session');
            assert.ok(!opts.body.includes(native.key));
        }
        const req={get:name=>h.get(name),body:opts.body?JSON.parse(opts.body):null};
        const headers=new Headers();
        let status=200;
        const res={
            once(){}, set(k,v){headers.set(k,v);return this;},type(v){return this.set('Content-Type',v);},
            status(n){status=n;return this;},
            json:v=>Response.json(v,{status,headers}),send:v=>new Response(v,{status,headers}),
        };
        return routes.get(path)(req,res);
    });
}

test('the native gateway uses voice discovery, Bearer-only authentication and a single streaming MP3 request',async t=>{
    const calls=[];
    const browser=routeTest(t,async(url,opts)=>{
        calls.push([url,opts]);
        if(opts.method==='GET')return Response.json({voices:[{voice_id:'private',name:'private'}]});
        return new Response('demo-mp3',{headers:{'content-type':'audio/mpeg'}});
    });
    assert.equal(await voicePluginOrigin(),origin);
    assert.equal(browser.mock.calls[0].arguments[1].headers,undefined);
    assert.equal(await checkElevenVoices(native.url,native.key,undefined,relayHeaders),1);
    assert.equal(calls.length,1);
    assert.equal(calls[0][0],origin+'/elevenlabs/v2/voices?page_size=10');
    assert.equal(await (await fetchVoiceAudio(native,'hello')).text(),'demo-mp3');
    assert.equal(calls.length,2);
    assert.equal(calls[1][0],origin+'/elevenlabs/v1/text-to-speech/demo_id/stream?output_format=mp3_44100_128');
    assert.deepEqual(JSON.parse(calls[1][1].body),{model_id:native.model,text:'hello'});
    for(const [,opts] of calls){
        assert.equal(opts.redirect,'error');
        assert.equal(opts.headers.Authorization,'Bearer mock-token');
        assert.ok(Object.keys(opts.headers).every(k=>['Authorization','Content-Type'].includes(k)));
    }
});

test('OpenRouter discovery keeps model voice defaults separate from native IDs',async t=>{
    const calls=[];
    routeTest(t,async(url,opts)=>{
        calls.push([url,opts]);
        return opts.method==='GET'?Response.json({data:[{id:'elevenlabs/eleven-v3',supported_voices:['george']}]}):
            new Response('demo',{headers:{'content-type':'audio/mpeg'}});
    });
    const url=origin+'/openrouter/api/v1';
    const voices=new Map();
    const [model]=await fetchVoiceModels(url,native.key,undefined,voices,true,relayHeaders);
    assert.equal(voices.get(model),'george');
    assert.equal(calls[0][0],url+'/models?output_modalities=speech');
    await fetchVoiceAudio({...native,family:'openai',url,model,voiceId:voices.get(model)},'test');
    assert.equal(calls[1][0],url+'/audio/speech');
    assert.deepEqual(JSON.parse(calls[1][1].body),{input:'test',model,voice:'george',response_format:'mp3'});
});

test('the optional plugin rejects other origins and paths before contacting the provider',async t=>{
    const request=t.mock.fn();
    routeTest(t,request);
    for(const url of ['https://different.example.org/elevenlabs',origin+'/other',origin+'/openrouter/api']){
        await assert.rejects(checkElevenVoices(url,native.key,undefined,relayHeaders),/配置不符/);
    }
    await assert.rejects(fetchVoiceAudio({...native,voiceId:'bad/path'},'test'),/Voice ID/);
    await assert.rejects(fetchVoiceAudio({...native,key:''},'test'),/API Key/);
    assert.equal(request.mock.callCount(),0);
    for(const url of ['http://speech.example.org','https://user@speech.example.org',origin+'/a']){
        assert.throws(()=>registerSpeechRoutes({},url),/HTTPS/);
    }
});

test('the plugin does not retry speech, disclose upstream messages or fall back to direct requests',async t=>{
    const request=t.mock.fn(async()=>Response.json({detail:{status:'voice_not_found',message:'private'}},{status:400}));
    const browser=routeTest(t,request);
    await assert.rejects(fetchVoiceAudio(native,'sensitive'),e=>/音色/.test(e.message)&&!/sensitive|private|mock-token/.test(e.message));
    assert.equal(request.mock.callCount(),1);
    browser.mock.restore();
    const missing=t.mock.method(globalThis,'fetch',async()=>new Response('not installed',{status:404}));
    await assert.rejects(fetchVoiceAudio(native,'hello'),/当前酒馆未提供/);
    assert.equal(missing.mock.callCount(),1);
});

test('direct ElevenLabs voice connection test sends only the native key and never requests models',async t=>{
    const request=t.mock.method(globalThis,'fetch',async()=>Response.json({voices:[]}));
    assert.equal(await checkElevenVoices('https://api.elevenlabs.io','mock-key'),0);
    const [url,opts]=request.mock.calls[0].arguments;
    assert.equal(url,'https://api.elevenlabs.io/v2/voices?page_size=10');
    assert.equal(opts.credentials,'omit');
    assert.deepEqual(opts.headers,{'xi-api-key':'mock-key'});
    assert.equal(request.mock.callCount(),1);
});

test('relay discovery distinguishes a missing route, denied status and unavailable release', async t => {
    for (const status of [404, 401, 403, 503]) {
        const mock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status }));
        await assert.rejects(voicePluginOrigin(), new RegExp('HTTP ' + status));
        mock.mock.restore();
    }
});
