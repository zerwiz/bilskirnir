/**
 * Chats and memory outlive a restart, and a second hall merges into the first, on the server's own database schema.
 * Both halls are synthetic and live in temp folders.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { ground, raise, type Hall } from './hall-under-test.js';

const MERGE = path.resolve(import.meta.dirname, '../../scripts/hall-merge.py');

/** A data home as the scripts know it: <home>/data/grokbot.db and <home>/data/engines. */
function dataHome() {
  const dir = ground();
  const data = path.join(dir, 'data');
  fs.mkdirSync(data);
  return { dir, env: { DB_PATH: path.join(data, 'grokbot.db'), ENGINES_DIR: path.join(data, 'engines') } };
}

const first = async (hall: Hall) => (await hall.call('GET', '/api/bots')).body.bots[0];
const said = async (hall: Hall, id: string) => (await hall.call('GET', `/api/bots/${id}/rows`)).body.rows
  .filter((r: any) => r.body.type === 'message' && r.body.role === 'user').map((r: any) => r.body.text);

test('a restart keeps the chats, and a second hall merges in without touching the current conversation', async () => {
  const main = dataHome();
  const other = dataHome();

  let hall = await raise(main.env, main.dir);
  const agent = await first(hall);
  await hall.call('POST', `/api/bots/${agent.id}/messages`, { text: 'the old chat' });
  await hall.stop();

  hall = await raise(main.env, main.dir);
  assert.equal((await first(hall)).id, agent.id);
  assert.deepEqual(await said(hall, agent.id), ['the old chat']);
  await hall.stop();

  const stray = await raise(other.env, other.dir);
  await stray.call('POST', `/api/bots/${(await first(stray)).id}/messages`, { text: 'the stray chat' });
  await stray.call('POST', '/api/bots', { name: 'Only there' });
  await stray.stop();

  execFileSync('python3', [MERGE, other.dir, main.dir, '--apply'], { encoding: 'utf8' });

  const db = new Database(main.env.DB_PATH, { readonly: true });
  assert.equal((db.pragma('integrity_check') as any)[0].integrity_check, 'ok');
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  const past = db.prepare('SELECT body FROM rows WHERE bot_id=? AND generation<0').all(agent.id) as any[];
  assert.ok(past.some((r) => JSON.parse(r.body).text === 'the stray chat'));
  db.close();

  hall = await raise(main.env, main.dir);
  try {
    assert.deepEqual(await said(hall, agent.id), ['the old chat']);
    const names = (await hall.call('GET', '/api/bots')).body.bots.map((b: any) => b.name);
    assert.ok(names.includes('Only there'), names.join(', '));
  } finally { await hall.stop(); }
});
