import { terminal, outcomes, speechParts } from './calls.js';
import { randomBubbleGapMs, splitTranslation } from './conversation.js';

// One call owns one ledger and at most one in-flight turn. Invalidate the
// request before aborting, including on barge-in and host chat switches.
export function startCall({ id, incoming, rows, ui, request, save, finish, invitation = {}, now = Date.now }) {
    const start = { role:'char', callId:id, callStart:true, incoming, ts:now(), replyGroupId:id,
        text:incoming ? '[对方打来电话]' : '[用户拨打电话]', ...invitation };
    rows.push(start);
    save();
    let phase = incoming ? 'incoming' : 'dial';
    let pending, timer, retry, lastTurn, partial;
    const current = () => rows.filter(m => m.callId === id && !m.callStart && !m.status);
    const draw = (error = '') => ui.update({ phase, start, lines:current(), busy:!!pending, error,
        canRoll:!!lastTurn && rows.at(-1) === lastTurn.row && !pending && phase === 'talk' });
    function keepPartial() {
        if (!partial) return;
        const {text,turn} = partial;
        partial = null;
        const row = {role:'char',text,callId:id,ts:now(),replyGroupId:id+'-'+rows.length};
        if (turn.replace) rows.pop();
        rows.push(row);
        lastTurn = {row, kind:turn.kind,input:turn.input,historyEnd:turn.historyEnd};
        save();
    }
    function cancel() {
        keepPartial();
        const old = pending;
        pending = null;
        old?.abort();
        clearTimeout(timer);
    }
    function end(status, sms, byText = false) {
        if (phase === 'done') return;
        phase = 'done';
        cancel();
        rows.push(terminal(start, status, now()));
        if (sms) rows.push({role:'char', text:sms, ts:now(), replyGroupId:id+'-sms'});
        save();
        ui.close(outcomes[status], byText || status === 'interrupted');
        finish(status, byText);
    }
    function connect() {
        phase = 'talk';
        start.connected = now();
        start.text = start.incoming ? '[对方来电，用户接听]' : '[用户拨打电话，对方接听]';
        save();
    }
    function deliver(turn, result) {
        if (result.declined) return end(result.declined, result.sms);
        if (phase === 'dial') connect();
        pending = retry = partial = null;
        const { text, sound, heart, thinking, wiEffects } = result;
        if (text || sound) {
            const row = { role:'char', text, sound, heart, thinking, wiEffects, ts:now(), callId:id,
                replyGroupId:id+'-'+rows.length };
            if (turn.replace) rows.pop();
            rows.push(row);
            lastTurn = { row, kind:turn.kind, input:turn.input, historyEnd:turn.historyEnd };
            save();
        }
        if (result.hang) {
            phase = 'ending';
            timer = setTimeout(() => end('hung'), text ? Math.min(5200, 1200 + text.length*80) : 300);
        }
        draw();
    }
    async function run(turn) {
        cancel();
        const ctrl = pending = new AbortController();
        retry = null;
        draw();
        // Read the network continuously. A single timer paces the latest snapshot,
        // including providers that return the entire answer in one chunk.
        const ringUntil = turn.kind === 'dial' ? turn.at + 2200 + Math.random()*1500 : 0;
        let parts = [], result, shown = 0, length = 0, started, waiting = false;
        function wait(ms) {
            waiting = true;
            timer = setTimeout(() => { waiting = false; play(); }, ms);
        }
        function play() {
            if (pending !== ctrl || waiting) return;
            if (phase === 'dial') {
                const until = result?.declined === 'unanswered' ? turn.at + 12000 : ringUntil;
                if (until > now()) return wait(until - now());
                if (result?.declined) return deliver(turn, result);
                connect();
                draw();
            }
            if (!parts.length) {
                if (result) deliver(turn, result);
                return;
            }
            if (!shown) { shown = 1; started = now(); }
            const visible = parts.slice(0, shown);
            const { original } = splitTranslation(visible.at(-1));
            const chars = Array.from(original);
            length += Math.max(3, Math.ceil(chars.length / 24));
            const growing = length < chars.length;
            if (growing) visible[visible.length-1] = chars.slice(0,length).join('');
            else length = chars.length;
            const text = visible.join('\n');
            if (partial?.text !== text) {
                partial = {text,turn};
                ui.preview(text,turn.replace);
            }
            if (growing) return wait(65);
            if (shown < parts.length) {
                const gap = randomBubbleGapMs({role:'char', text:parts[shown]});
                const remaining = Math.max(0, gap - (now() - started));
                shown++;
                length = 0;
                started = now() + remaining;
                return wait(remaining);
            }
            if (result) deliver(turn, result);
        }
        try {
            result = await request(turn, ctrl.signal, text => {
                if (pending !== ctrl || !text) return;
                parts = speechParts(text);
                play();
            });
            if (pending !== ctrl) return;
            if (!result.declined && !result.text && !result.hang && !result.sound) throw Error('empty');
            parts = speechParts(result.text);
            play();
        } catch (e) {
            if (pending !== ctrl) return;
            clearTimeout(timer);
            pending = null;
            retry = partial ? {...turn,replace:true} : turn;
            keepPartial();
            draw(e.display || '暂时无法连接，请重试');
        }
    }
    function speak(input, display = input) {
        if (phase !== 'talk' || !input.trim()) return;
        cancel();
        const historyEnd = rows.length;
        rows.push({role:'user', text:display.trim(), ts:now(), callId:id});
        save();
        run({ kind:'talk', input:input.trim(), historyEnd });
    }
    const dial = () => run({ kind:'dial', input:'[对方给你打来电话]', historyEnd:rows.length-1, at:now() });
    ui.bind({
        speak,
        accept() {
            if (phase !== 'incoming') return;
            cancel();
            connect();
            run({kind:'accept', input:'[对方接起了你打去的电话]', historyEnd:rows.length-1});
        },
        decline: () => phase === 'incoming' && end('rejected'),
        sms: () => phase === 'incoming' && end('rejected', '', true),
        hang: () => end(phase === 'dial' ? retry ? 'failed' : 'cancelled' : 'ended'),
        pause: () => speak('[对方没有出声]', '[沉默，没有说话]'),
        retry() { if (retry) phase === 'dial' ? dial() : run(retry); },
        roll() {
            if (!pending && lastTurn && rows.at(-1) === lastTurn.row && phase === 'talk') {
                run({...lastTurn, kind:lastTurn.kind === 'dial' ? 'accept' : lastTurn.kind,
                    input:lastTurn.kind === 'dial' ? '[你刚接起对方的电话]' : lastTurn.input, replace:true});
            }
        },
        stop() {
            if (phase !== 'talk' || !pending) return;
            cancel();
            draw();
        },
    });
    if (incoming) {
        draw();
        timer = setTimeout(() => end('missed'), 30000);
    } else dial();
    return { interrupt: () => end('interrupted'), id };
}
