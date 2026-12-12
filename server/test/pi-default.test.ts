import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, stubDoor } from './hall-under-test.js';

/** plan 259 §15.7, step 3: pi is the default engine for a new agent; an existing agent keeps Hermes until moved. */

const STUB = path.resolve(import.meta.dirname, 'fixtures', 'pi-stub.mjs');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const starts = (dir: string, botId: string) => {
  try { return fs.readFileSync(path.join(dir, 'pi', botId, 'agent', 'stub-argv.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).argv as string[]); } catch { return []; }
};
async function talk(hall: { call: (m: string, p: string, b?: unknown) => Promise<any> }, botId: string, text: string) {
  const n = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.length;
  await hall.call('POST', `/api/bots/${botId}/messages`, { text });
  for (let i = 0; i < 450; i++) {
    const rows = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.slice(n);
    if (rows.some((r: any) => (r.body.type === 'message' && r.body.role === 'assistant' && !r.body.streaming) || r.body.type === 'notice')
      && !(await hall.call('GET', '/api/bots')).body.live?.[botId]?.isRunning) return;
    await sleep(100);
  }
  throw new Error(`no answer to ${text}`);
}
const CATALOG = `cat <<'EOF2'
catalog[1]{provider,model,context,max_out}:
  "anthropic","claude-haiku-4-5","200K","64K"
EOF2`;

test('a new agent runs on pi; the first keeps the machine\'s Hermes; one control moves either, and nothing is lost', async () => {
  const dir = ground();
  stubDoor(dir, 'bin/model/catalog.sh', CATALOG);
  const hall = await raise({ PI_BIN: STUB, PI_ENGINES_DIR: path.join(dir, 'pi') }, dir);
  try {
    const first = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.equal(first.engine, 'hermes', 'the agent that was there keeps Hermes');
    const made = await hall.call('POST', '/api/bots', { name: 'Second' });
    assert.equal(made.status, 200, made.text);
    const second = made.body.bot;
    assert.equal(second.engine, 'pi', 'a new agent runs on pi');
    assert.equal(second.toolsEditable, true);

    // the walls hold on pi: a plain agent's pi has no shell and no files; a change of tools resumes it with the new set
    await talk(hall, second.id, 'hello');
    assert.ok(starts(dir, second.id)[0].includes('--no-builtin-tools'), 'a plain agent gets none of pi\'s built-in tools');
    assert.equal((await hall.call('PATCH', `/api/bots/${second.id}`, { tools: ['web', 'terminal'] })).status, 200, 'a pi agent\'s tools are the hall\'s to set');
    await talk(hall, second.id, 'again');
    const resumed = starts(dir, second.id)[1];
    assert.ok(resumed, 'pi was started again for the new tools');
    assert.equal(resumed[resumed.indexOf('--tools') + 1], 'bash', 'terminal is pi\'s bash, and nothing else');
    assert.ok(resumed.includes('--session'), 'the conversation goes on');

    // the choice survives a move to Hermes and back
    await hall.call('PUT', `/api/bots/${second.id}/pi-model`, { model: 'anthropic/claude-haiku-4-5' });
    let r = await hall.call('POST', `/api/bots/${second.id}/engine/switch`, { to: 'hermes' });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.engine.engine, 'hermes');
    r = await hall.call('POST', `/api/bots/${second.id}/engine/switch`, { to: 'pi' });
    assert.equal(r.body.engine.engine, 'pi');
    const again = (await hall.call('GET', '/api/bots')).body.bots.find((b: any) => b.id === second.id);
    assert.equal(again.piModel, 'anthropic/claude-haiku-4-5');
  } finally {
    await hall.stop();
  }
});

test('BILSKIRNIR_DEFAULT_ENGINE=hermes keeps new agents on Hermes', async () => {
  const dir = ground();
  const hall = await raise({ PI_BIN: STUB, PI_ENGINES_DIR: path.join(dir, 'pi'), BILSKIRNIR_DEFAULT_ENGINE: 'hermes' }, dir);
  try {
    await hall.call('GET', '/api/bots');
    const made = await hall.call('POST', '/api/bots', { name: 'Second' });
    assert.equal(made.body.bot.engine, 'hermes');
  } finally {
    await hall.stop();
  }
});
