import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { bellLine } from '../src/lib/bell.js';
import { ground, raise, stubDoor } from './hall-under-test.js';

const ROSTER = `echo '{"figures":[{"figure":"sindri","name":"Sindri","descriptor":"","roles":[],"crafts":[],"description":"","model":"","harness":""}],"projects":[]}'`;

test('a waiting card rings the notify door once, naming the agent and the question', async () => {
  const dir = ground();
  const rung = path.join(dir, 'rung');
  stubDoor(dir, 'bin/agents/figures.sh', ROSTER);
  stubDoor(dir, 'bin/notify/send.sh', `printf '%s|' "$@" >> '${rung}'; echo >> '${rung}'`);
  // no window is open: nothing listens for events while the card is raised
  const hall = await raise({ BILSKIRNIR_BELL: '1' }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    await hall.call('POST', '/api/figures/send', { botId: bot.id, figure: 'sindri', task: 'a task' });
    for (let i = 0; i < 50 && !fs.existsSync(rung); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 300));
    const calls = fs.readFileSync(rung, 'utf8').trim().split('\n');
    assert.equal(calls.length, 1);
    assert.match(calls[0], /--severity\|HIGH\|--key\|bilskirnir:approval:apr_/);
    assert.ok(calls[0].includes(`${bot.name} waits for your approval in Bilskirnir: may it send Sindri out?`), calls[0]);
  } finally { await hall.stop(); }
});

test('a command the engine wants to run is not quoted on the way out', () => {
  const line = bellLine('Nanna', 'hermes:command', 'hermes: curl -H "Authorization: Bearer s3cret" example.test');
  assert.ok(!line.includes('s3cret'), line);
  assert.match(line, /may it run a command\?/);
});
