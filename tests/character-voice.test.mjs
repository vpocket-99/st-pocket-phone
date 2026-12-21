import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as voice from '../voice-api.js';
import * as rules from '../conversation.js';

const source=readFileSync(new URL('../index.js',import.meta.url),'utf8');
const load=(ctx, settings)=>{
    const deps={...rules,...voice,document:{addEventListener(){}},window:{addEventListener(){}},
        getContext:()=>ctx,extension_settings:{'st-pocket-phone':settings},saveSettingsDebounced(){}};
    return new Function(...Object.keys(deps),
        source.slice(source.indexOf('const MODULE_NAME'),source.indexOf('jQuery(async () => {'))+
        'return {voiceConfig,voiceContactList,voiceEditorHtml,voiceContactHeading, getCharacterOverride};'
    )(...Object.values(deps));
};

test('global voice settings have no ID input or writes to the active character',()=>{
    const api=source.slice(source.indexOf('data-api-panel="voice"'),source.indexOf('data-api-panel="image"'));
    assert.doesNotMatch(api,/pp-voice-id|data-voice-provider|Voice ID/);
    const save=source.slice(source.indexOf('function saveVoicePageForm('),source.indexOf('function saveCurrentVoiceAsCustomProvider'));
    assert.doesNotMatch(save,/getCharacterOverride|voiceId|characterOverrides/);
});

test('the voice page offers both direct providers and custom URL even in device mode',()=>{
    const section=source.slice(source.indexOf('<section data-api-panel="voice"'),source.indexOf('<section data-api-panel="image"'));
    const markup=new Function(source.slice(source.indexOf('const BUILTIN_VOICE_PROVIDERS'),source.indexOf('const defaultSettings'))+
        'return `'+section+'`;')();
    const always=markup.slice(0,markup.indexOf('<div id="pp-voice-network"'));
    assert.doesNotMatch(always,/id="pp-voice-connection"/);
    assert.match(always,/<div id="pp-voice-provider-select" role="radiogroup"[^>]*>/);
    assert.deepEqual([...always.matchAll(/name="pp_voice_provider" value="([^"]+)"\s*\/?>([^<]+)/g)].map(m=>m.slice(1)),
        [['minimax','MiniMax'],['elevenlabs','ElevenLabs'],['openai','自定义 URL'],['device','设备朗读']]);
    assert.match(always,/id="pp-voice-favorite-select"/);
});

test('custom URL and favorites keep the built-in endpoints, model lists and identifiers independent',()=>{
    const ctx={characters:[{avatar:'a',name:'A'}],characterId:0};
    const ui=load(ctx,{voiceConnection:'custom',activeVoiceProviderId:'openai',
        voiceProviderConfigs:{openai:{url:'https://test.invalid/v1',model:'voice-1'}},
        voiceCustomProviders:[{id:'favorite',name:'MiniMax',family:'openai',url:'https://other.invalid/v1',model:'voice-2'}]});
    const mini=ui.voiceConfig('minimax','custom'), eleven=ui.voiceConfig('elevenlabs','custom');
    assert.equal(mini.url,'https://api.minimax.cn');
    assert.ok(mini.models.includes('speech-2.8-hd'));
    assert.equal(eleven.url,'https://api.elevenlabs.io');
    assert.ok(eleven.models.includes('eleven_v4'));
    assert.equal(ui.voiceConfig('openai','custom').model,'voice-1');
    assert.equal(ui.voiceConfig('favorite','custom').model,'voice-2');
});

test('two suppliers are scoped to the card even when names match, across threads and reloads',()=>{
    const ctx={characters:[{avatar:'one',name:'Alex'},{avatar:'two',name:'Alex'}],characterId:0};
    const settings={voiceConnection:'custom',activeVoiceProviderId:'minimax',characterOverrides:{'char:one':{phoneLanguage:'ja'}}};
    const ui=load(ctx,settings);
    voice.saveCharacterVoiceIds(ui.getCharacterOverride('char:one'),{elevenlabs:' one-A ', minimax:' one-B '});
    voice.saveCharacterVoiceIds(ui.getCharacterOverride('char:two'),{elevenlabs:'two-A',minimax:'two-B'});
    assert.equal(ui.voiceConfig('minimax','custom').voiceId,'one-B');
    assert.equal(ui.voiceConfig('elevenlabs','custom').voiceId,'one-A');
    assert.equal(settings.activeVoiceProviderId,'minimax');
    assert.equal(settings.characterOverrides['char:one'].phoneLanguage,'ja');
    ctx.characterId=1;
    const reopened=load(ctx,structuredClone(settings));
    assert.equal(reopened.voiceConfig('minimax','custom').voiceId,'two-B');
    assert.equal(reopened.voiceConfig('elevenlabs','custom').voiceId,'two-A');
    const contacts=reopened.voiceContactList();
    assert.equal(contacts.find(c=>c.current).key,'char:two');
    assert.deepEqual(contacts.map(c=>c.cardLabel).sort(),['one','two']);
    voice.saveCharacterVoiceIds(reopened.getCharacterOverride('char:two'),{minimax:''});
    assert.equal(reopened.voiceConfig('minimax','custom').voiceId,'');
    assert.equal(reopened.voiceConfig('elevenlabs','custom').voiceId,'two-A');
    ctx.characterId=0;
    assert.equal(reopened.voiceConfig('minimax','custom').voiceId,'one-B');
});

test('legacy, custom and shared provider IDs remain distinct when clearing overrides',()=>{
    const ov={voiceId:'old-m',activeVoiceProviderId:'minimax',voiceByProvider:{favorite:'old-custom'}};
    const ids=voice.characterVoiceIds(ov);
    assert.deepEqual(ids,{elevenlabs:'',minimax:'old-m',favorite:'old-custom'});
    voice.saveCharacterVoiceIds(ov,{...ids,elevenlabs:'new-e',minimax:''});
    assert.equal(voice.resolveVoiceId(ov,'minimax'),'');
    assert.equal(voice.resolveVoiceId(ov,'favorite','elevenlabs'),'old-custom');
    voice.saveCharacterVoiceIds(ov,{favorite:''});
    assert.equal(voice.resolveVoiceId(ov,'favorite','elevenlabs'),'new-e');
    assert.equal(voice.resolveVoiceId(ov,'favorite','minimax'),'');
    assert.ok(!('voiceId' in ov));
});

test('directory includes saved IDs beyond recent chats without changing the active chat',()=>{
    const ctx={characterId:0,characters:[{avatar:'a',name:'A'},{avatar:'b',name:'B'}]};
    const settings={voiceConnection:'custom',characterOverrides:{'char:c':{voiceElevenLabs:'" onclick="alert(1)'}},
        characterRoster:{'char:c':{name:'C',nickname:'<b>C</b>',hidden:true}}};
    const ui=load(ctx,settings);
    const entries=ui.voiceContactList();
    assert.equal(entries.length,3);
    const current=entries.find(e=>e.current);
    const saved=entries.find(e=>e.key==='char:c');
    assert.match(ui.voiceEditorHtml(current),/ElevenLabs Voice ID/);
    assert.match(ui.voiceEditorHtml(current),/MiniMax Voice ID/);
    assert.doesNotMatch(ui.voiceEditorHtml(saved),/" onclick="/);
    assert.doesNotMatch(ui.voiceContactHeading(saved),/<b>C<\/b>/);
    assert.equal(ctx.characterId,0);
    assert.equal(settings.characterRoster['char:c'].hidden,true);
    assert.equal(settings.characterOverrides['char:b'],undefined);
});

test('legacy voice presets migrate to device mode without reusing or exporting old keys',()=>{
    const settings={voiceConnection:'gateway',voiceProviderConfigs:{minimax:{key:'old-secret',model:'test'}},
        voiceCustomProviders:[{id:'other',family:'elevenlabs',url:'https://example.org',key:'other-secret'}]};
    const ui=load({characters:[{avatar:'one',name:'Alex'}],characterId:0},settings);
    assert.equal(ui.voiceConfig('minimax','custom').key,'');
    assert.equal(ui.voiceConfig('other','custom').key,'');
    assert.equal(settings.voiceConnection,'device');
    assert.equal(settings.voiceProviderConfigs.minimax.model,'test');
    assert.doesNotMatch(JSON.stringify(settings),/-secret/);
});

test('MiniMax defaults to China and preserves existing international and custom addresses',()=>{
    const ctx={characters:[{avatar:'A',name:'A'}],characterId:0};
    for (const url of ['', 'https://api.minimax.io','https://example.org/v1']) {
        const ui=load(ctx,{voiceProviderConfigs:{minimax:{url}}});
        const meta=ui.voiceConfig('minimax','custom');
        assert.equal(meta.url,url || 'https://api.minimax.cn');
        assert.equal(meta.key,'');
    }
});

test('custom URL and its saved favorites retain the selected model and separate character voice', () => {
    const ctx={characters:[{avatar:'A',name:'A'}],characterId:0};
    const settings={voiceConnection:'custom',activeVoiceProviderId:'openai',
        voiceProviderConfigs:{openai:{url:'https://example.org/v1', model:'custom-tts'}},
        voiceCustomProviders:[{id:'saved',family:'openai',url:'https://example.org/other/v1',model:'other-tts'}],
    };
    const ui=load(ctx,settings);
    assert.match(ui.voiceEditorHtml(ui.voiceContactList()[0]),/自定义 URL Voice ID/);
    voice.saveCharacterVoiceIds(ui.getCharacterOverride('char:A'),{openai:'speaker',elevenlabs:'other'});
    const next=load(ctx,structuredClone(settings));
    const provider=next.voiceConfig('openai','custom');
    assert.equal(provider.url,'https://example.org/v1');
    assert.equal(provider.model,'custom-tts');
    assert.equal(provider.voiceId,'speaker');
    assert.equal(next.voiceConfig('saved','custom').voiceId,'speaker');
    assert.equal(next.voiceConfig('saved','custom').model,'other-tts');
    assert.equal(next.voiceConfig('elevenlabs','custom').voiceId,'other');
});

test('a saved native gateway stays active under custom URL and the official choice always goes direct', () => {
    const settings = { voiceConnection: 'custom', activeVoiceProviderId: 'elevenlabs',
        characterOverrides: { 'char:a': { voiceElevenLabs: 'my-voice' } },
        voiceProviderConfigs: { elevenlabs: { url: 'https://example.org/elevenlabs', model: 'eleven_v3' } } };
    const ui = load({ characters: [{ avatar: 'a', name: 'A' }], characterId: 0 }, settings);
    const active = ui.voiceConfig(undefined, 'custom');
    assert.equal(settings.activeVoiceProviderId, 'customEleven');
    assert.equal(active.url, 'https://example.org/elevenlabs');
    assert.equal(active.voiceId, 'my-voice');
    assert.equal(active.model, 'eleven_v3');
    const official = ui.voiceConfig('elevenlabs', 'custom');
    assert.equal(official.url, 'https://api.elevenlabs.io');
    assert.equal(official.viaTavern, false);
});
