import { createTagStreamParser, splitTranslation } from './conversation.js';

// Presets store just the editable behavior. The actors, available destinations
// and output schema are derived from the current turn and never saved here.
export const ENTRY = 'pp_phone_social';
export const DEFAULT_SOCIAL_RULES = `【人物往来 · 公开与私下】
按各人的性格、彼此的交情和本轮发生的事，决定谁还想单独找谁说话。有人当众不便问，散了才追问一句；有人在群里答应得痛快，转头又找旁人商量。也可以说到这里就算了。
- 人物可以私下找用户，也可以彼此联系。各有各的事，不必句句围着用户，也不必把群里的话换个地方再说一遍。
- 分清谁在场、谁听过哪句话。没参与的事，没人转述就不知情。愿意对一个人说的话，未必愿意让旁人知道。
- 接着先前的事说也可以。称呼、口吻和反应轻重看发言人和收信人的关系，不替用户回话。`;

export function enabled(record) {
    return !!record && record.socialEnabled !== false &&
        record.settings.extensions?.['st-pocket-phone']?.socialEnabled !== false;
}

export function ensureEntry(settings, record) {
    let entry = settings.prompts.find(p => p.identifier === ENTRY);
    if (!entry) {
        entry = {identifier:ENTRY, name:'👥 自主社交', role:'system', system_prompt:false,
            marker:false, content:record.socialRules?.trim?.() || DEFAULT_SOCIAL_RULES, injection_trigger:[]};
        settings.prompts.push(entry);
    }
    for (const {order} of settings.prompt_order) {
        if (order.some(row => row.identifier === ENTRY)) continue;
        const reaction = order.findIndex(row => row.identifier === 'sms_character');
        const format = order.findIndex(row => ['sms_format','pp_group_format','sms_user_input'].includes(row.identifier));
        order.splice(reaction >= 0 ? reaction+1 : format >= 0 ? format : order.length, 0,
            {identifier:ENTRY, enabled:false});
    }
    return entry;
}

export function saveEntry(record, enabled, content) {
    const settings = record.settings;
    ensureEntry(settings, record).content = content.trim() || DEFAULT_SOCIAL_RULES;
    settings.extensions ??= {};
    (settings.extensions['st-pocket-phone'] ??= {}).socialEnabled = enabled;
    record.socialEnabled = enabled;
    delete record.socialRules;
    record.savedAt = Date.now();
}

// Keep target selection independent of the host and model. All names in
// the response must resolve to a route built from local identities.
export function persona(user) {
    return user.avatarId ? 'persona:' + user.avatarId : 'name:' + user.name;
}

function audience(room) {
    if (!room.group && room.contactId) return [room.contactId];
    if (room.direct === true && !room.spectator && room.group?.members?.length === 1 ||
        room.spectator === true && !room.direct && room.group?.members?.length >= 2) {
        return room.group.members.map(m => m.profileId);
    }
    return [];
}

function equalGroup(a,b) {
    return a.length === b.length && a.every(id => id && b.includes(id)) && new Set(a).size === a.length;
}

export function matchesAudience(room, ids) {
    return ids.length > 0 && equalGroup(audience(room), ids);
}

// The first use pins the identity and roster. Later edits must not silently
// widen the audience or reset a choice saved by the user.
export function roster(room) {
    return room.group?.members?.map(m => m.profileId).filter(Boolean) || audience(room);
}

export function defaults(room, user) {
    if (!room?.mainChatId || room.kind === 'branch' || room.socialEnabled != null ||
        room.socialCreate != null || room.socialReceive != null || room.socialPersona != null ||
        room.socialRoster != null || room.socialNeedsReview) return;
    const owner = persona(user);
    if ((room.sharePersona && room.sharePersona !== owner) ||
        (room.ppAudiences?.[room.ppAudienceId]?.persona || owner) !== owner) return;
    const source = room.group && !room.direct && !room.spectator;
    const ids = source ? room.group.members.map(m => m.profileId) : audience(room);
    if (ids.length < (source ? 2 : 1) || !ids.every(id => typeof id === 'string' && id) ||
        new Set(ids).size !== ids.length) return;
    return {socialPersona:owner, socialRoster:ids, ...(source
        ? {socialEnabled:true, socialCreate:true} : {socialReceive:true})};
}

export function consent(room, user) {
    const ids = roster(room);
    return room.socialPersona === persona(user) && !!ids.length &&
        (!room.group || ids.length === room.group.members.length) && equalGroup(ids, room.socialRoster || []);
}

function busy(room) {
    return room.messages.some(m => m.pending || m.socialReview);
}

function available(source, rooms, actors, user, options, create) {
    const ids = actors.map(a => a.profileId);
    const matches = rooms.filter(r => matchesAudience(r, ids));
    if (matches.length > 1) return;
    const target = matches[0];
    if (target) {
        if (!(target.socialReceive && consent(target,user) || defaults(target,user)?.socialReceive)
            || options.busyDraft?.(target) || busy(target)) return;
    } else {
        if (!create) return;
        // Never create a shadow private conversation for an unbound main
        // contact, a legacy member without an ID, or an ambiguous namesake.
        const names = actors.map(a => a.name);
        if (ids.length === 1 && options.mainName === names[0] && rooms.some(r => !r.group && !r.contactId)) return;
        if (rooms.some(r => (r.direct || r.spectator) && r.group?.members?.length === ids.length &&
            r.group.members.every(m => names.includes(m.name)))) return;
    }
    const group = target ? target.group : source.group;
    const members = actors.map(actor => group?.members.find(m => m.profileId === actor.profileId) || actor);
    const translate = group ? group.translate !== false : !!options.mainLanguage;
    const languages = members.map(m=>group ? m.language || options.languages.get(m.profileId) || group.language || '自动' : options.mainLanguage || '自动');
    return {target, actors, members, translate, languages, count:target?.messages.length, last:target?.messages.at(-1)};
}

// Private turns can start an exchange only with the current contact as
// the first speaker. Never send another conversation's messages to the model.
function privatePeers(source, linked, user, options) {
    const actor = source.direct ? source.group?.members?.[0] : options.mainContact;
    if (!actor?.profileId || !matchesAudience(source,[actor.profileId])) return [];
    const peers = new Map([[actor.profileId,actor]]);
    for (const room of linked) {
        const preferences = defaults(room,user) || (consent(room,user) && room);
        if (!preferences) continue;
        const people = room.group?.members || [];
        if (room.direct ? !preferences.socialReceive :
            room.spectator || !preferences.socialEnabled || !people.some(m => m.profileId === actor.profileId)) continue;
        for (const m of people) if (!peers.has(m.profileId)) peers.set(m.profileId,m);
    }
    return [...peers.values()];
}

export function prepare(source, rooms, user, options) {
    if (!source || source.spectator || source.kind === 'branch' || !source.mainChatId
        || !consent(source,user) || !rooms.includes(source)) return;
    const direct = !!source.direct || !source.group;
    if (direct ? !source.socialReceive : !source.socialEnabled) return;
    const linked = rooms.filter(t => t !== source && t.kind !== 'branch' && t.mainChatId === source.mainChatId);
    let members = direct ? privatePeers(source,linked,user,options) : source.group.members;
    if (members.length < 2 || members.some(m=>!m.profileId || !m.name || m.name === user.name)
        || new Set(members.map(m=>m.name)).size !== members.length) return;
    // Rotate once per outgoing turn, never per plan evaluation. The same
    // target order must be reconstructed after the streamed reply.
    if (members.length > 8) {
        const fixed = direct ? 1 : 0;
        const turns = source.messages.reduce((n,m)=>n+Number(m.role==='user'),0);
        const start = fixed + Math.max(0,turns-1) % (members.length-fixed);
        members = [...members.slice(0,fixed),...members.slice(start),...members.slice(fixed,start)];
    }
    const actors = direct ? members.slice(0,1) : members;
    const create = direct || source.socialCreate;
    const routes = [];
    function add(people) {
        if (routes.length >= 16 || !people.some(m=>actors.includes(m))) return;
        const item = available(source,linked,people,user,options,create);
        if (item) routes.push(item);
    }
    // Leave room for peer chats even when there are many private contacts.
    if (!direct) for (const actor of members.slice(0,8)) add([actor]);
    for (const room of linked.filter(r=>r.spectator)) {
        const ids = audience(room);
        const people = members.filter(m=>ids.includes(m.profileId));
        if (people.length >= 2 && people.length === ids.length) add(people);
    }
    if (create) {
        // Use disjoint pairs to reach members outside the first DM slots.
        // Leave the normal small-group order and 16-target cap intact.
        const paired = new Set();
        if (!direct && members.length > 8) {
            for (let i=8; i<members.length && routes.length<16; i+=2) {
                const j = i+1 < members.length ? i+1 : 0;
                const pair = [members[i],members[j]];
                paired.add(Math.min(i,j)+'/'+Math.max(i,j));
                if (!linked.some(r=>equalGroup(audience(r),pair.map(m=>m.profileId)))) add(pair);
            }
        }
        for (let i=0; i<actors.length && routes.length<16; i++) {
            for (let j=i+1; j<members.length && routes.length<16; j++) {
                if (paired.has(i+'/'+j)) continue;
                const pair = [members[i],members[j]];
                if (!linked.some(r=>equalGroup(audience(r),pair.map(m=>m.profileId)))) add(pair);
            }
        }
    }
    if (!direct) for (const actor of members.slice(8)) add([actor]);
    if (!routes.length) return;
    const choices = routes.map(r=>envelope(r.actors)+'　'+r.languages.join('、')+'，'+(r.translate?'外语附中文':'不附译文'));
    const prompt = [
        '【可选的群外联系】先完整回复当前窗口。最后另起一行写一组 <social>…</social>，没有私下联系写 <social></social>。只使用下列可选目标的开标签，每个目标最多一次。',
        ...choices,
        '私聊是这个人单独发给用户，不用署名，以 </私聊> 结束。互聊只有列出的成员在场，逐条写“姓名：气泡”，以 </互聊> 结束。第一条必须由当前窗口的角色发出。不可代用户发言。',
        '每段都是独立的短信对话。只沿用本轮已启用的解读和心理话格式，分别放在对应私聊或互聊的开标签内、第一条气泡前。互聊心声只为实际发言的成员署名，不写进群里。',
        '气泡照常使用 <msg>、<voice>、<ima>、<表情>，仅用可用表情，译文用 <i18n> 放在对应气泡内。按目标所列顺序使用各自语言与翻译设置。不要发送款项、拨号、撤回或嵌套其他对话。'
    ].join('\n');
    return {source, routes, prompt, actors:actors.map(m=>m.profileId),
        scope:JSON.stringify([source.id,source.mainChatId,persona(user),roster(source),members.map(m=>m.profileId)])};
}

function plain(text) {
    return typeof text === 'string' && text.trim() && text.length <= 500 && !/[<>{}\u0000-\u001f]/u.test(text);
}

// Only the envelope selects an audience. The contents go through the same
// bubble decoder as an open conversation, with a separate parser per room.
function envelope(actors) {
    const names = actors.map(m=>m.name.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('、','&#12289;'));
    return names.length === 1 ? '<私聊 对象="'+names[0]+'">' : '<互聊 成员="'+names.join('、')+'">';
}

function resolveEnvelope(plan, tag, attr, value) {
    if ((tag==='私聊') !== (attr==='对象')) return -1;
    const parts = tag==='私聊' ? [value] : value.split('、');
    const names = parts.map(x=>x.trim().replaceAll('&#12289;','、').replaceAll('&quot;','"').replaceAll('&amp;','&'));
    if ((tag==='私聊') !== (names.length===1)) return -1;
    return plan.routes.findIndex(r=>equalGroup(names,r.actors.map(m=>m.name)));
}

async function parseRoom(plan,index,body) {
    const route = plan.routes[index];
    if (!route || /<\/?(?:social\b|私聊|互聊|photo_memory\b|红包|转账|电话|撤回|recall\b)/i.test(body)) return;
    const rows = [];
    let invalid = false;
    const speaker = name => {
        if (!name && route.actors.length===1) return route.actors[0].name;
        if (route.actors.some(m=>m.name===name)) return name;
        invalid = true;
        return null;
    };
    speaker.known = name => route.actors.some(m=>m.name===name);
    const parser = createTagStreamParser(b=>rows.push(b),null,speaker,null,{taggedOnly:true});
    await parser.push(body);
    await parser.end();
    if (invalid || !rows.length || parser.social || parser.dialing) return;
    const messages = [];
    for (const row of rows) {
        const sender = route.members[route.actors.findIndex(m=>m.name===row.speaker)];
        if (!sender || (!messages.length && !plan.actors.includes(sender.profileId)) || row.payment || row.recall) return;
        const {original,translation} = splitTranslation(row.text);
        // Only in-band translations and existing voice pause marks belong
        // inside a bubble. Never turn malformed control tags into memory.
        const clean = row.role==='voice' ? original.replace(/<#\d+(?:\.\d+)?#>/g,'') : original;
        if (!clean.trim() || /[<>]|\{\{|\}\}/.test(clean+translation)) return;
        const text = route.translate ? row.text : original;
        messages.push({role:row.role,text,ppLocal:true,speaker:sender.name,speakerId:sender.profileId});
    }
    const thinking = parser.getThinking();
    const heart = parser.getHeart();
    if (thinking) messages[0].thinking = thinking;
    if (heart) messages[0].heart = heart;
    return messages;
}

// Decode the frozen selections first. Recheck the live window, membership,
// opt-outs and pending messages after the last asynchronous parser step.
export async function readDeliveries(plan,current,raw) {
    if (!raw?.startsWith('<')) return raw==='无' ? {items:[],skipped:0} : deliveries(plan,current(),raw);
    const blocks = /<(私聊|互聊)\s+(对象|成员)\s*=\s*(?:"([^"\r\n<>]+)"|'([^'\r\n<>]+)')\s*>([\s\S]*?)<\/\1\s*>/gu;
    const parsed = new Map();
    let end=0, count=0;
    for (const block of raw.matchAll(blocks)) {
        if (raw.slice(end,block.index).trim()) return;
        end = block.index + block[0].length;
        count++;
        const [,tag,attr,quoted,single,body] = block;
        const index = resolveEnvelope(plan,tag,attr,quoted ?? single);
        if (index<0 || parsed.has(index)) continue;
        const messages = await parseRoom(plan,index,body);
        if (messages) parsed.set(index,messages);
    }
    if (!count || raw.slice(end).trim()) return;
    const active = current();
    if (!active || plan.scope!==active.scope || plan.prompt!==active.prompt) return;
    const items = [];
    for (const [index,messages] of parsed) {
        const route = liveRoute(plan,active,index);
        if (route) items.push({route,messages});
    }
    return {items,skipped:count-items.length};
}

function liveRoute(plan,activePlan,index) {
    const selected = plan.routes[index], now = activePlan.routes[index];
    if (!selected || !now || selected.target !== now.target || selected.count !== now.count || selected.last !== now.last
        || !selected.actors.every((m,i)=>m.profileId === now.actors[i]?.profileId)) return;
    return now;
}

// Read-only compatibility for older templates. New prompts never request JSON.
function decode(plan, activePlan, entry, legacy) {
    if (!Array.isArray(entry?.lines) || !entry.lines.length || entry.lines.length>3) return;
    let index;
    if (legacy) {
        if (!Number.isInteger(entry.target)) return;
        index = entry.target - 1;
    } else {
        if (!Array.isArray(entry.members) || typeof entry.player !== 'boolean') return;
        index = plan.routes.findIndex(r=>entry.player === (r.actors.length === 1)
            && equalGroup(r.actors.map(m=>m.name),entry.members));
    }
    const now = liveRoute(plan,activePlan,index);
    if (!now) return;
    const messages = [];
    for (const line of entry.lines) {
        if (typeof line?.text !== 'string') return;
        const i = legacy ? (Number.isInteger(line.from) ? line.from-1 : -1) : now.actors.findIndex(m=>m.name===line.from);
        const sender = now.members[i];
        if (!sender || (!messages.length && !plan.actors.includes(sender.profileId))) return;
        const match = line.text.trim().match(/^([^<>]+)<i18n>([^<>]+)<\/i18n>$/i);
        const text = match?.[1] ?? line.text, translation = match?.[2] ?? line.translation;
        if (!plain(text) || (translation != null && !plain(translation))) return;
        const extra = translation && now.translate ? '<i18n>'+translation.trim()+'</i18n>' : '';
        messages.push({ role:'char', text:text.trim()+extra, ppLocal:true,
            ...(now.target && !now.target.group ? {} : { speaker:sender.name, speakerId:sender.profileId }) });
    }
    return {route:now, messages};
}

export function deliveries(plan, activePlan, raw) {
    if (!plan || !activePlan || !raw || plan.scope !== activePlan.scope || plan.prompt !== activePlan.prompt) return;
    let value;
    try { value = JSON.parse(raw); } catch { return; }
    const legacy = !Array.isArray(value);
    const rows = legacy ? [value] : value;
    const results = new Map();
    for (const row of rows) {
        const valid = decode(plan,activePlan,row,legacy);
        if (valid && !results.has(valid.route)) results.set(valid.route,valid);
    }
    return {items:[...results.values()], skipped:rows.length-results.size};
}

export function delivery(plan, activePlan, raw) {
    return deliveries(plan,activePlan,raw)?.items[0];
}

export function createRoom(route,source,user,id) {
    const members = route.actors.map(({name,profileId,language})=>({name,profileId,language,manual:true,aliases:[]}));
    return {
        id, title:members.map(m=>m.name).join('、').slice(0,64), renamed:true,
        connected:true, mainChatId:source.mainChatId, messages:[], scene:'', ...(members.length>1 ? {syncMain:false} : {}),
        direct:members.length===1, spectator:members.length>1, socialReceive:true,
        socialPersona:persona(user), socialRoster:members.map(m=>m.profileId),
        group:{members,locked:true,translate:route.translate,language:source.group?.language || ''}
    };
}
