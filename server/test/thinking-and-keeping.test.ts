import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { freePort, ground, raise, stubDoor } from './hall-under-test.js';

test('off reaches the engine in the run body, for this conversation only; the file opens; the well is told when asked', async () => {
  const runs: any[] = [];
  const port = await freePort();
  const engine = http.createServer((q, a) => {
    let s = '';
    q.on('data', (d) => (s += d));
    q.on('end', () => {
      if (q.method === 'POST' && q.url === '/v1/runs') { runs.push(JSON.parse(s)); a.setHeader('content-type', 'application/json'); return a.end(`{"run_id":"r${runs.length}"}`); }
      if (q.url?.endsWith('/events')) { a.setHeader('content-type', 'text/event-stream'); return a.end('data: {"event":"run.completed","output":"noted"}\n\n'); }
      a.setHeader('content-type', 'application/json'); a.end('{"status":"ok"}');
    });
  });
  await new Promise<void>((r) => engine.listen(port, '127.0.0.1', () => r()));
  const dir = ground();
  const told = path.join(dir, 'told');
  stubDoor(dir, 'bin/records/mimir.sh', `printf '%s\\n' "$@" > '${told}'`);
  const hall = await raise({ HERMES_URL: `http://127.0.0.1:${port}` }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const say = async (text: string) => {
      const n = runs.length;
      await hall.call('POST', `/api/bots/${bot.id}/messages`, { text });
      for (let i = 0; i < 80 && runs.length === n; i++) await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 300));
      return runs[n].model_options.reasoning;
    };
    assert.equal(bot.thinkingOff, false);
    assert.deepEqual(await say('first words'), { effort: 'medium' });
    assert.equal((await hall.call('PUT', `/api/conversations/${bot.id}/thinking`, { off: 'yes' })).status, 400);
    await hall.call('PUT', `/api/conversations/${bot.id}/thinking`, { off: true });
    assert.equal((await hall.call('GET', '/api/bots')).body.bots[0].thinkingOff, true);
    assert.deepEqual(await say('quickly now'), { enabled: false });

    const generation = (await hall.call('GET', `/api/conversations/${bot.id}`)).body.conversations[0].generation;
    const file = await hall.call('GET', `/api/conversations/${bot.id}/${generation}/export`);
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-disposition')!, /attachment; filename="[\w-]+\.md"/);
    assert.match(file.text, /# Conversation with /);
    assert.match(file.text, /first words[\s\S]*noted[\s\S]*quickly now/);

    assert.ok(!fs.existsSync(told), 'nothing goes to the well unasked');
    const kept = await hall.call('POST', `/api/conversations/${bot.id}/${generation}/remember`);
    assert.equal(kept.status, 200, kept.text);
    const args = fs.readFileSync(told, 'utf8').split('\n');
    assert.equal(args[0], 'observe');
    assert.match(args[1], /opened with: first words/);

    await hall.call('POST', `/api/bots/${bot.id}/fresh`);
    assert.deepEqual(await say('a new talk'), { effort: 'medium' });
  } finally { engine.close(); await hall.stop(); }
});
