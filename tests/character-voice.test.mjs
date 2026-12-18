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

test('two suppliers are scoped to the card even when names match, across threads and reloads',()=>{
    const ctx={characters:[{avatar:'one',name:'Alex'},{avatar:'two',name:'Alex'}],characterId:0};
    const settings={voiceConnection:'gateway',activeVoiceProviderId:'minimax',characterOverrides:{'char:one':{phoneLanguage:'ja'}}};
    const ui=load(ctx,settings);
    voice.saveCharacterVoiceIds(ui.getCharacterOverride('char:one'),{elevenlabs:' one-A ', minimax:' one-B '});
    voice.saveCharacterVoiceIds(ui.getCharacterOverride('char:two'),{elevenlabs:'two-A',minimax:'two-B'});
    assert.equal(ui.voiceConfig('minimax','gateway').voiceId,'one-B');
    assert.equal(ui.voiceConfig('elevenlabs','gateway').voiceId,'one-A');
    assert.equal(settings.activeVoiceProviderId,'minimax');
    assert.equal(settings.characterOverrides['char:one'].phoneLanguage,'ja');
    ctx.characterId=1;
    const reopened=load(ctx,structuredClone(settings));
    assert.equal(reopened.voiceConfig('minimax','gateway').voiceId,'two-B');
    assert.equal(reopened.voiceConfig('elevenlabs','gateway').voiceId,'two-A');
    const contacts=reopened.voiceContactList();
    assert.equal(contacts.find(c=>c.current).key,'char:two');
    assert.deepEqual(contacts.map(c=>c.cardLabel).sort(),['one','two']);
    voice.saveCharacterVoiceIds(reopened.getCharacterOverride('char:two'),{minimax:''});
    assert.equal(reopened.voiceConfig('minimax','gateway').voiceId,'');
    assert.equal(reopened.voiceConfig('elevenlabs','gateway').voiceId,'two-A');
    ctx.characterId=0;
    assert.equal(reopened.voiceConfig('minimax','gateway').voiceId,'one-B');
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
    const settings={voiceConnection:'gateway',characterOverrides:{'char:c':{voiceElevenLabs:'" onclick="alert(1)'}},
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
