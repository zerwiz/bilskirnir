import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { raise } from './hall-under-test.js';

test('the Library search finds past conversations of the reader’s own agents, one hit each, and opens them', async () => {
  const hall = await raise();
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const say = (text: string) => hall.call('POST', `/api/bots/${bot.id}/messages`, { text });
    await say('the raven flies at dawn over the orchard');
    await say('and the raven comes home at dusk');
    await new Promise((r) => setTimeout(r, 500));
    await hall.call('POST', `/api/bots/${bot.id}/fresh`);
    await say('a second talk, about the raven and the mill');

    const found = (await hall.call('GET', '/api/library/search?q=Raven')).body;
    assert.deepEqual(found.hits, []);
    // one hit per conversation, newest first, each with its own path
    assert.equal(found.conversations.length, 2);
    assert.deepEqual(found.conversations.map((h: any) => [h.current, h.role]), [[true, 'user'], [false, 'user']]);
    assert.match(found.conversations[1].snippet, /raven comes home at dusk/);
    assert.match(found.conversations[0].path, new RegExp(`^conv:${bot.id}/\\d+$`));
    // every word, in one message
    assert.deepEqual((await hall.call('GET', '/api/library/search?q=raven%20orchard')).body.conversations.map((h: any) => h.current), [false]);
    assert.deepEqual((await hall.call('GET', '/api/library/search?q=raven%20nowhere')).body.conversations, []);
    // the path opens through rank 7's own route
    const gen = found.conversations[1].generation;
    assert.ok((await hall.call('GET', `/api/conversations/${bot.id}/${gen}`)).body.rows.some((r: any) => r.body.text === 'the raven flies at dawn over the orchard'));

    // someone else's search never reaches this agent's words
    const db = new Database(path.join(hall.dir, 'hall.db'));
    const t = crypto.randomBytes(16).toString('hex');
    db.prepare('INSERT INTO users(id,email,name,created_at) VALUES (?,?,?,?)').run('usr_other', 'other@example.test', 'x', Date.now());
    db.prepare('INSERT INTO auth_sessions(token,user_id,created_at,expires_at) VALUES (?,?,?,?)').run(t, 'usr_other', Date.now(), Date.now() + 3600_000);
    db.close();
    const theirs = await (await fetch(`${hall.url}/api/library/search?q=raven`, { headers: { cookie: `grokbot_session=${t}` } })).json();
    assert.deepEqual(theirs.conversations, []);
    assert.equal((await fetch(`${hall.url}/api/conversations/${bot.id}/${gen}`, { headers: { cookie: `grokbot_session=${t}` } })).status, 404);
  } finally { await hall.stop(); }
});
