import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Archive,exportThread,importThread,memoryText} from '../branches.js';

function volume(parts, text='周末约好南门见') {
    return {id:'private-volume',ids:parts.map(p=>p.id),version:Archive.version(JSON.stringify(parts.map(p=>p.text))),text};
}
function example() {
    const parts = [
        {id:'private-pending',text:'南门见',count:1,version:'private-version'},
        {id:'host/private-batch',text:'改约周末',count:2,floors:['private-batch']},
        {id:'private-muted',text:'仅留作存档',count:1,enabled:false},
        {id:'private-review',text:'等待核对旧事',count:1,enabled:false,review:true},
    ];
    const add=(i,text)=>({role:'char',text,ts:5,ppPart:parts[i].id,ppAudience:'private-list'});
    return {
        title:'出游',mainChatId:'private-main',autoCompress:false,
        socialPersona:'private-persona',sharedMemory:['private-context'],shareGroup:'private-grant',
        memoryParts:parts,memoryVolumes:[volume(parts.slice(0,2))],
        messages:[
            {...add(0,'在南门吧'),ppQueued:'private-queue'},
            {...add(1,'周五不行'),ppFloor:'private-batch'},
            {...add(1,'改周末吧'),ppFloor:'private-batch'},
            add(2,'停用的原句'),add(3,'待核对的原句'),
            {role:'char',text:'后来的问候',ts:6},
        ]
    };
}
function portable(record,summary='') {
    const before=structuredClone(record);
    const file=exportThread(record,'小季',summary);
    assert.deepEqual(record,before);
    assert.doesNotMatch(JSON.stringify(file),/private-|ppPart|ppAudience|ppQueued|ppFloor|socialOrigin|socialChild|socialPersona|mainChatId|memoryParts|shareGroup/);
    const copy=importThread(JSON.parse(JSON.stringify(file)),'copy');
    assert.equal(copy.mainChatId,'');
    assert.equal(copy.kind,'branch');
    return copy;
}

test('portable archives keep source links without host references and stay stable on a second export',()=>{
    const rec=portable(example());
    assert.equal(rec.autoCompress,false);
    assert.equal(rec.segments.length,4);
    assert.equal(rec.memoryVolumes.length,1);
    const ids=rec.segments.map(s=>s.id);
    assert.deepEqual(rec.messages.map(m=>m.archivedIn),[ids[0],ids[1],ids[1],ids[2],ids[3],undefined]);
    assert.deepEqual(rec.memoryVolumes[0].ids,ids.slice(0,2));
    assert.equal(rec.segments[2].enabled,false);
    assert.equal(rec.segments[2].review,false);
    assert.equal(rec.segments[3].review,true);
    assert.equal(memoryText(rec),'周末约好南门见');
    assert.equal(memoryText(rec,2),'南门见');
    const again=portable(rec);
    assert.deepEqual(again.segments,rec.segments);
    assert.deepEqual(again.messages,rec.messages);
    assert.deepEqual(again.memoryVolumes,rec.memoryVolumes);
    again.segments[0].text='北门见';
    assert.equal(memoryText(again),'北门见\n\n改约周末');
});

test('missing source, sent segment and invalidated stage never duplicate or resurrect history',()=>{
    const rec=example();
    rec.memoryParts.push({id:'private-orphan',text:'private-unrelated'});
    rec.memoryVolumes.push({ids:['host/private-missing'],text:'private-foreign-summary'});
    rec.memoryParts[0].sent='private-batch';
    const copy=portable(rec,'已经写回的主聊摘要');
    assert.equal(copy.memoryVolumes,undefined);
    assert.equal(copy.messages[0].archivedIn,undefined);
    assert.equal(memoryText(copy),'已经写回的主聊摘要\n\n改约周末');
    const changed=example();
    changed.memoryParts[0].text='站台见';
    const other=portable(changed);
    assert.equal(other.memoryVolumes[0].review,true);
    assert.equal(other.memoryVolumes[0].enabled,false);
    assert.equal(memoryText(other),'站台见\n\n改约周末');
    changed.memoryParts[1].count++;
    const mismatch=portable(changed);
    assert.equal(mismatch.segments[1].review,true);
    assert.equal(memoryText(mismatch),'站台见');
});

test('social review suppresses affected summaries on both export and import without copying origin or permissions',()=>{
    const rec=example();
    Object.assign(rec.messages[1],{socialReview:true,socialOrigin:'private-trigger',socialChild:{id:'private-room'}});
    const copy=portable(rec);
    assert.equal(copy.messages[1].socialReview,true);
    assert.equal(copy.segments[1].review,true);
    assert.equal(memoryText(copy),'南门见');
    const file=exportThread(example(),'甲');
    file.thread.messages[0].socialReview=true;
    file.thread.messages[0].socialOrigin='private-trigger';
    file.thread.memoryVolumes[0].extra='private-setting';
    const imported=importThread(file,'new');
    assert.equal(memoryText(imported),'改约周末');
    assert.doesNotMatch(JSON.stringify(imported),/private-/);
});

test('independent volumes retain disabled state and linked handoffs only collapse legacy branch segments',()=>{
    const branch={title:'旧支线',kind:'branch',segments:[{id:'one',text:'旧段1'},{id:'two',text:'旧段2'}],
        messages:[{role:'char',text:'一',archivedIn:'one'},{role:'user',text:'二',archivedIn:'two'}]};
    branch.memoryVolumes=[{...volume(branch.segments,'早期回顾'),enabled:false}];
    const copy=portable(branch);
    assert.equal(memoryText(copy),'旧段1\n\n旧段2');
    assert.equal(copy.memoryVolumes[0].enabled,false);
    copy.memoryVolumes[0].enabled=true;
    assert.equal(memoryText(copy),'早期回顾');
    const linked={...branch,kind:'linked',mainChatId:'private-main',
        messages:[...branch.messages,{role:'user',text:'后话',ppPart:'private-extra'}],
        memoryParts:[{id:'private-extra',text:'后来去海边',count:1}]};
    const converted=portable(linked,'线下衔接');
    assert.equal(converted.memoryVolumes,undefined);
    assert.equal(memoryText(converted),'线下衔接\n\n后来去海边');
    assert.deepEqual(converted.messages.map(m=>m.archivedIn),['main-summary','main-summary',converted.segments[1].id]);
});
