import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanWorldInfo } from '../world-scan.js';
import { branchMessages } from '../branches.js';

function scan(rows, options = {}) {
    return scanWorldInfo({
        entries: rows.map((row,uid) => ({ uid, world:'book', order:100, position:1, key:[], ...row })),
        chat:['Hello', 'yesterday'], filename:'Test', tags:['tag'], settings:{world_info_depth:1},
        maxContext:10000, globalScanData:{trigger:'normal'}, chat_metadata:{},
        substituteParams:s=>s, getTokenCountAsync:async s=>s.length, getStringHash:s=>s,
        ...options,
    });
}

test('card filters, switches, per-entry depth, regex, generation type, and secondary keys', async () => {
    const result = await scan([
        {key:['HELLO'],content:'a'},
        {key:['hello'],caseSensitive:true,content:'x'},
        {key:['yesterday'],content:'x'},
        {key:['/YESTERDAY/i'],scanDepth:2,content:'b'},
        {key:['hello'],selective:true,keysecondary:['other'],selectiveLogic:2,content:'c'},
        {key:['hello'],selective:true,keysecondary:['other'],selectiveLogic:3,content:'x'},
        {constant:true,disable:true,content:'x'},
        {constant:true,characterFilter:{names:['Test'],isExclude:true},content:'x'},
        {constant:true,characterFilter:{tags:['tag']},content:'d'},
        {constant:true,triggers:['regenerate'],content:'x'},
        {constant:true,content:'@@dont_activate\nx'},
        {content:'@@activate\ne'},
    ]);
    assert.equal(result.worldInfoAfter,'e\nd\nc\nb\na');
});

test('minimum activation, recursion, group priority and budget use the host settings',async()=>{
    const result = await scan([
        {key:['yesterday'],content:'start'},
        {key:['start'],content:'chain',delayUntilRecursion:true},
        {key:['chain'],content:'yes',group:'g',groupOverride:true},
        {key:['chain'],content:'no',group:'g'},
        {key:['start'],content:'no',excludeRecursion:true},
    ],{settings:{world_info_depth:1,world_info_min_activations:1,world_info_recursive:true}});
    assert.equal(result.worldInfoAfter,'yes\nchain\nstart');
    const short = await scan([
        {constant:true,content:'1234567'},{constant:true,content:'ok',ignoreBudget:true},
    ],{settings:{world_info_budget:100,world_info_budget_cap:5}});
    assert.equal(short.worldInfoAfter,'ok');
});

test('timed effects respect real message counts, cooldown and per-window isolation',async()=>{
    const a={}, b={};
    const rows=[{key:['wake'],content:'timer',sticky:3,cooldown:2},{constant:true,delay:5,content:'later'}];
    const at=async (chat_metadata,messageCount,word)=> (await scan(rows,{chat:[word],messageCount,chat_metadata})).worldInfoAfter;
    assert.equal(await at(a,1,'wake'),'timer');
    assert.equal(await at(b,3,'nothing'),'');
    assert.equal(await at(a,3,'nothing'),'timer');
    assert.equal(await at(a,4,'wake'),'');
    assert.equal(await at(a,5,'wake'),'later');
    assert.equal(await at(a,6,'wake'),'later\ntimer');
});

test('before/after, author note slots, outlet, depth and examples are scoped to the branch',async()=>{
    const lore=await scan(['before','after','top','bottom','depth','exampleTop','exampleBottom','out'].map((content,position)=>({
        constant:true, position,content,role:2,depth:2,outletName:'test',
    })));
    const prompts=['worldInfoBefore','charDescription','worldInfoAfter','dialogueExamples','history','input'].map(identifier=>({
        identifier,content:identifier==='history'?'{{phoneHistory}}':'{{outlet::test}} {{phoneInput}}',
    }));
    const rows=branchMessages({prompts,order:prompts.map(({identifier})=>({identifier,enabled:true})),
        card:{description:'profile',mes_example:'example'},user:{name:'U'},scene:'',
        data:{lore,phoneHistory:'first\nlast',historyLines:['first','last'],phoneInput:'now'}});
    assert.match(rows[0].content,/top\n+bottom/);
    assert.deepEqual(rows.slice(1).map(m=>m.content.trim()),['before','profile','after','exampleTop\nexample\nexampleBottom','first','depth','last','out now']);
    assert.equal(rows.find(m=>m.content==='depth').role,'assistant');
});
