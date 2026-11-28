import assert from 'node:assert/strict';
import { test } from 'node:test';
import { raise } from './hall-under-test.js';

test('an earlier conversation opens after New conversation, and its words are found', async () => {
  const hall = await raise();
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const say = (text: string) => hall.call('POST', `/api/bots/${bot.id}/messages`, { text });
    await say('the Raven flies at dawn');
    await new Promise((r) => setTimeout(r, 500));
    await hall.call('POST', `/api/bots/${bot.id}/fresh`);
    await say('a second talk');

    const list = (await hall.call('GET', `/api/conversations/${bot.id}`)).body.conversations;
    assert.deepEqual(list.map((c: any) => [c.opening, c.current]), [['a second talk', true], ['the Raven flies at dawn', false]]);
    const old = (await hall.call('GET', `/api/conversations/${bot.id}/${list[1].generation}`)).body;
    assert.ok(old.rows.some((r: any) => r.body.text === 'the Raven flies at dawn'));
    const hits = (await hall.call('GET', `/api/conversations/${bot.id}/search?q=raven`)).body.hits;
    assert.equal(hits.length, 1);
    assert.equal(hits[0].generation, list[1].generation);
    assert.deepEqual((await hall.call('GET', `/api/conversations/${bot.id}/search?q=%25`)).body.hits, []);

    assert.equal((await hall.call('GET', `/api/conversations/${bot.id}/99`)).status, 404);
    assert.equal((await hall.call('GET', '/api/conversations/bot_nobody')).status, 404);
    assert.equal((await fetch(`${hall.url}/api/conversations/${bot.id}`)).status, 401);
  } finally { await hall.stop(); }
});
