// A phone archive is a projection. It never advances delivery, rewrites chat
// rows, or copies another window's context into a stored summary.
export const floorId = row => row.extra?.pocket_phone_batch;
export const floorMode = row => row.extra?.pocket_phone_import_mode;

// One Tavern message can contain several independently scoped excerpts. Keep
// only the boundaries and delivery metadata in extra, never a second copy of
// the text. An edit in Tavern must be reflected on the next phone turn.
const timelineStart = '【小手机聊天记录】\n<phone>\n';
const timelineEnd = '\n</phone>\n【小手机聊天结束，以下回到线下。各段仅限当时的参与者知情。】';

export function timelineBody(parts) {
    return timelineStart + parts.map(p=>p.head+'\n'+p.inner).join('\n\n') + timelineEnd;
}

// Project the physical row back into per-room batches for prompts, edits,
// exports and archive coverage. Never expose an ambiguous body to any room.
export function timelineRows(row) {
    const parts = row.extra.pocket_phone_segments;
    const body = row.mes || '';
    if (!Array.isArray(parts) || !parts.length || !body.startsWith(timelineStart) || !body.endsWith(timelineEnd)) return [];
    const text = body.slice(timelineStart.length, -timelineEnd.length);
    const blocks = text.split(/\n\n(?=【线上(?:群聊|私聊|互聊) · )/);
    if (blocks.length !== parts.length || parts.some((p,i)=>!p?.thread || !p.batch || !p.head ||
        !blocks[i].startsWith(p.head+'\n'))) return [];
    return parts.map((p,i)=>{
        const mes = p.head+'\n<phone>\n'+blocks[i].slice(p.head.length+1)+'\n</phone>';
        return {name:row.name, send_date:row.send_date, is_user:row.is_user, is_system:row.is_system, mes, extra:{
            type:row.extra.type, pocket_phone:true, pocket_phone_import:true,
            pocket_phone_thread:p.thread, pocket_phone_batch:p.batch, pocket_phone_until:p.until,
            pocket_phone_count:p.count, pocket_phone_prefix_count:p.prefix,
            pocket_phone_import_mode:p.prefix ? 'memory' : 'raw',
            pocket_phone_private_summary:p.privateSummary, pocket_phone_share_summary:p.shareSummary,
        }};
    });
}

// Preserve each return to a room. Adjacent arrivals from the same peer can
// share a heading, but a change of group audience must always start a new one.
export function deliveryRuns(queues) {
    const timeline = [];
    for (const q of queues) for (const m of q.messages) timeline.push({q,m});
    timeline.sort((a,b)=>(a.m.ts||0)-(b.m.ts||0) || (a.m.ppOrder||0)-(b.m.ppOrder||0));
    const runs = [];
    for (const {q,m} of timeline) {
        let run = runs.at(-1);
        if (run?.q!==q || run.messages[0].ppAudience!==m.ppAudience) {
            run = {q, messages:[], prefix:0};
            runs.push(run);
            q.runs.push(run);
        }
        run.messages.push(m);
    }
    return runs;
}
const summaryPattern = /【短信摘要】\n([\s\S]*?)(?=\n\n【最近短信原文】\n|\n<\/phone>)/;
const memoryBody = row => floorMode(row) === 'memory' ? row.mes.match(summaryPattern)?.[1] : '';
const excerpt = row => row.mes.match(/<phone>\n([\s\S]*?)\n<\/phone>/)?.[1];

// Lightweight change detection, not a content identifier. Always match
// membership and order by message references / original batch IDs first.
export function version(text) {
    let a = 1, b = 0;
    for (let i=0; i<text.length; ++i) {
        a = (Math.imul(a, 31) + text.charCodeAt(i)) | 0;
        b = (Math.imul(b, 131) ^ text.charCodeAt(i)) | 0;
    }
    return text.length + '/' + a + '/' + b;
}

export function sources(messages, rows) {
    const byPart = new Map(), byFloor = new Map(), floors = new Map();
    function add(map, id, m) {
        if (!id) return;
        if (!map.has(id)) map.set(id, []);
        map.get(id).push(m);
    }
    for (const m of messages) {
        add(byPart, m.ppPart, m);
        add(byFloor, m.ppFloor, m);
    }
    for (const row of rows) {
        const id = floorId(row);
        if (id) floors.set(id, floors.has(id) ? null : row);
    }
    return { byPart, byFloor, floors };
}

export function usable(part, src, render) {
    if (part.review || part.sent) return false;
    const matches = src.byPart.get(part.id);
    if (!matches || matches.length !== part.count || matches.some(m => m.socialReview)) return false;
    if (!part.floors) return matches.every(m=>!m.ppFloor && !src.floors.has(m.ppQueued))
        && version(render(matches)) === part.version;
    const rows = part.floors.map(k => src.floors.get(k));
    if (!rows.length || rows.some(r => !r || r.is_system || floorMode(r) !== 'raw')) return false;
    const members = part.floors.flatMap(k => src.byFloor.get(k) || []);
    return members.length === matches.length && members.every((m,i)=>m===matches[i])
        && version(rows.map(r => r.mes).join('\n')) === part.version;
}

// Only replace complete source intervals. Mixed, incomplete, muted or edited
// coverage is never used to approximate what goes to Tavern.
export function reusePrefix(rec, messages, cut, render) {
    const parts = rec.memoryParts;
    if (!cut || !parts?.length) return { count:0, texts:[] };
    const byId = new Map(parts.map(p=>[p.id,p]));
    let count = 0;
    const texts = [];
    while (count < cut) {
        const p = byId.get(messages[count]?.ppPart);
        if (!p || p.sent || p.floors || p.review || p.enabled === false || !p.count || count+p.count > cut) break;
        const batch = messages.slice(count,count+p.count);
        if (batch.some(m=>m.ppPart!==p.id || m.socialReview) || version(render(batch))!==p.version) break;
        texts.push(p.text);
        count += p.count;
    }
    return {count,texts};
}

// A backlog should not turn into a single unbounded model request. Always
// finish a bubble or host row, even when it alone is larger than this target.
export const maxChars = 32000;
export const maxBubbles = 1200;
export function chunkEnd(live,end,render) {
    let n = 0, size = 0;
    while (n<end && n<maxBubbles) {
        const len = render([live[n]]).length + 1;
        if (n && size + len > maxChars) break;
        size += len;
        n++;
    }
    return n;
}

// Separate the three lanes. A private local fragment must never become part
// of a summary about to be written. Never split an existing host floor.
export function candidates({sources:src, pending, local, rows, tailStart, pendingCut=tailStart, render}) {
    const groups = [];
    for (const [kind,list] of [['pending',pending],['local',local]]) {
        const live = list.filter(m=>!m.ppPart && !m.socialReview && !m.archivedIn);
        const end = kind==='pending' ? pendingCut(live) : tailStart(live);
        if (!end) continue;
        const first = live[0];
        let n = 0;
        while (n<end && n<maxBubbles && live[n].ppAudience === first.ppAudience && live[n].socialOrigin === first.socialOrigin && !live[n].pending) n++;
        if (!n) continue;
        const messages = live.slice(0,chunkEnd(live,n,render));
        const text = render(messages);
        groups.push({ kind, messages, text, version:version(text), all:live });
    }
    const raw = rows.filter(r=>{
        const id=floorId(r), ms=src.byFloor.get(id);
        return id && src.floors.get(id) === r && floorMode(r)==='raw' && excerpt(r)
            && ms?.length && (!r.extra.pocket_phone_count || r.extra.pocket_phone_count===ms.length)
            && !ms.some(m=>m.ppAudience!==ms[0].ppAudience || m.socialOrigin!==ms[0].socialOrigin || m.ppPart || m.socialReview || m.pending || m.archivedIn);
    });
    const all = raw.flatMap(r=>src.byFloor.get(floorId(r)));
    const end = tailStart(all);
    const chosen = [], messages = [];
    let size = 0;
    for (const r of raw) {
        const ms = src.byFloor.get(floorId(r));
        if (ms.length+messages.length>end) break;
        if (messages.length && (ms[0].ppAudience!==messages[0].ppAudience || ms[0].socialOrigin!==messages[0].socialOrigin)) break;
        const len=excerpt(r).length+2;
        if (chosen.length && (messages.length+ms.length>maxBubbles || size+len>maxChars)) break;
        size+=len;
        chosen.push(r);
        messages.push(...ms);
    }
    if (chosen.length) groups.push({kind:'floor',messages,all,
        text:chosen.map(excerpt).join('\n\n'),floors:chosen.map(floorId),
        version:version(chosen.map(r=>r.mes).join('\n'))});
    return groups;
}

// A stage can use original summaries only, never another stage. A hidden or
// edited source disqualifies the whole stage without hiding its valid siblings.
export function stages(items, volumes=[]) {
    const map = new Map(items.map(item=>[item.id,item]));
    const positions=new Map(items.map((item,i)=>[item.id,i]));
    const used = new Set(), replacements = new Map();
    for (const v of volumes) {
        if (v.enabled===false || v.review || !v.ids?.length || v.ids.some((id,i)=>!map.has(id) || used.has(id)
            || (i && positions.get(id)<=positions.get(v.ids[i-1])))) continue;
        const originals=v.ids.map(id=>map.get(id).text);
        if (v.version!==version(JSON.stringify(originals))) continue;
        for (const id of v.ids) {
            used.add(id);
            replacements.set(id,'');
        }
        replacements.set(v.ids.at(-1),v.text);
    }
    return { used, replacements };
}

export function stageBatch(items, volumes) {
    const {used}=stages(items,volumes);
    const earlier=items.slice(0,-2).filter(s=>!used.has(s.id)).slice(0,12);
    if (earlier.length<2) return null;
    return {ids:earlier.map(s=>s.id),version:version(JSON.stringify(earlier.map(s=>s.text))),
        text:earlier.map((s,i)=>'第 '+(i+1)+' 段\n'+s.text).join('\n\n')};
}

export function branchText(items, volumes) {
    const {replacements}=stages(items,volumes);
    return items.map(s=>replacements.get(s.id)??s.text).filter(Boolean).join('\n\n');
}

// Preserve the exact position of host rows and their raw tails. All changes
// are made on copies passed to the phone prompt, never on ctx.chat.
export function project(rec, rows, src, render, allowed) {
    const replace = new Map(), covered = new Set(), events = new Map();
    const local = [];
    for (const part of rec.memoryParts || []) {
        if (!usable(part,src,render)) continue;
        const members=src.byPart.get(part.id);
        const silent=part.enabled===false;
        if (!part.floors && !silent && members.some(m=>!allowed.has(m))) continue;
        covered.add(part.id);
        if (!part.floors) {
            if (!silent) local.push(part);
            continue;
        }
        for(const id of part.floors) replace.set(id,'');
        if (!silent) events.set(part.floors.at(-1),part);
    }
    const items=[];
    for (const r of rows) {
        const id=floorId(r);
        if (!id || src.floors.get(id)!==r) continue;
        const body=memoryBody(r);
        if (body) events.set(id,{id:'host/'+id,text:body,host:true});
        if (events.has(id)) items.push(events.get(id));
    }
    const {replacements}=stages(items,rec.memoryVolumes);
    for(const [id,p] of events) {
        const text=replacements.get(p.id)??p.text;
        if (p.host) {
            if (text!==p.text) replace.set(id,src.floors.get(id).mes.replace(summaryPattern,()=>text ? '【短信摘要】\n'+text : ''));
        } else replace.set(id,text ? '<phone>\n【此前短信摘要】\n'+text.replaceAll('{{','{\u200B{')+'\n</phone>' : '');
    }
    return {replace,covered,items,local};
}
