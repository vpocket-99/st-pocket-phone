import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTagStreamParser, isReply, messageContent, recallSeenPercent, recallUserMessage } from '../conversation.js';

test('a recall is one complete reply, even when its markers straddle SSE frames', async () => {
    const replies = [];
    const parser = createTagStreamParser(b => replies.push(b));
    for (const chunk of ['<think>\n<撤回>例子</撤回>\n</think>\n<撤', '回>等一下', '，我想你了</撤']) {
        await parser.push(chunk);
        assert.deepEqual(replies, []);
    }
    await parser.push('回><msg>晚安</msg>');
    assert.equal(await parser.end(), 2);
    assert.deepEqual(replies, [
        { role: 'char', text: '等一下，我想你了', recall: 'char' },
        { role: 'char', text: '晚安' },
    ]);
    assert.ok(isReply(replies[0]));
    assert.equal(messageContent(replies[0]), '[已撤回] 等一下，我想你了');
});

test('wrapped, nested and unfinished recalls stay concealed, including a whole recalled reply', async () => {
    for (const raw of ['<msg><撤回>秘密</撤回></msg>', '<撤回>\n<msg>秘密</msg>\n</撤回>',
        '<撤回>秘密', '<think>没有闭合\n<撤回>秘密</撤回>', '<recall> 秘密 </recall>']) {
        const replies = [];
        const parser = createTagStreamParser(b => replies.push(b));
        for (const ch of raw) await parser.push(ch);
        await parser.end();
        assert.deepEqual(replies, [{role:'char',text:'秘密',recall:'char'}], raw);
    }
});

test('a user recall draws once at the 50% boundary, survives reload and never exposes a quote or sticker URL', () => {
    for (const [draw, expected] of [[0.49999,'用户撤回了一条消息'], [0.5,'用户撤回了一条消息：[表情] 眨眼']]) {
        const user = {role:'user',text:'眨眼',stickerUrl:'https://example.org/a.png',quote:{text:'quote'},pending:true};
        assert.ok(recallUserMessage(user, undefined, () => draw));
        const restored = JSON.parse(JSON.stringify(user));
        assert.equal(recallUserMessage(restored, 100, () => assert.fail('second draw')), false);
        assert.equal(messageContent(restored), expected);
        restored.pending = false;
        assert.equal(messageContent(restored), expected);
    }
});

test('recall visibility accepts a percentage with reliable endpoints and safe defaults', () => {
    for (const value of [null, undefined, '  ', true, 'bad', NaN, Infinity]) assert.equal(recallSeenPercent(value), 50);
    for (const [percent, draw, result] of [
        [0, 0.999999, 'hidden'], [100, 0, 'seen'], [25, 0.74999, 'hidden'], ['25', 0.75, 'seen'],
        [-1, 0.9999, 'hidden'], [101, 0, 'seen'],
    ]) {
        const user = {role:'user', text:'原文', pending:true};
        assert.ok(recallUserMessage(user, percent, () => draw));
        assert.equal(user.recall, result);
    }
});

test('late recall leaves the exact user message in every request and cannot recall someone else’s bubble', () => {
    const m = {role:'user',text:'原文',quote:{user:'Lin',text:'你好'},pending:false};
    const before = messageContent(m);
    assert.ok(recallUserMessage(m, 0, () => assert.fail('late recall must not draw')));
    assert.equal(messageContent(m), before);
    assert.equal(recallUserMessage({role:'char',text:'hi'}), false);
    assert.equal(recallUserMessage({role:'meta',text:'oops'}), false);
});
