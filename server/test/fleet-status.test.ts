import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { ground, raise, stubDoor } from './hall-under-test.js';

// An invented fleet: one machine at work, one holding, one silent.
const FLEET = {
  generated_at: new Date().toISOString(),
  from: 'alpha',
  machines: [
    { host: 'alpha', reachable: true, error: null, state: 'room', reasons: [], workers: 1, cores: 16, load: { '5m': 3.4 }, memory: { available_mb: 40960 },
      gpus: [{ use_pct: 62, mem_used_mb: 12288, mem_total_mb: 24576 }] },
    { host: 'beta', reachable: true, error: null, state: 'hold', reasons: ['CPU at 93 °C (limit 90 °C)'], workers: 2, cores: 8, load: { '5m': 11 }, memory: { available_mb: 2048 }, gpus: [] },
    { host: 'gamma', reachable: false, error: 'no answer in 15s', state: 'unknown', reasons: [], workers: null },
  ],
  claims: [
    { key: 'c1', role: 'worker', state: 'held', machine: 'alpha', errand: 'mend', agent: 'Sindri', task: 'Mend the gate', progress: 'tests running', pct: '60', waiting: null },
    { key: 'c2', role: 'worker', state: 'held', machine: 'Beta', errand: 'ship', agent: 'Eitri', task: 'Ship the page', progress: null, pct: null, waiting: 'the Allfather to seal the merge' },
    { key: 'c3', role: 'worker', state: 'done', machine: 'alpha', errand: 'old', agent: 'Brok', task: 'Old work', progress: null, pct: '100', waiting: null },
  ],
};

const boardDoor = `echo "$@" >> "$(dirname "$0")/asked"\ncat <<'EOF'\n${JSON.stringify(FLEET)}\nEOF`;

async function fleetTool(hall: Awaited<ReturnType<typeof raise>>, botId: string) {
  const token = crypto.createHmac('sha256', 'test-secret').update(`mcp:${botId}`).digest('hex');
  const rpc = async (method: string, params: unknown) => {
    const r = await fetch(`${hall.url}/mcp/${botId}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    assert.equal(r.status, 200, await r.clone().text());
    return ((await r.json()) as any).result;
  };
  return { list: () => rpc('tools/list', {}), call: () => rpc('tools/call', { name: 'fleet_status', arguments: {} }) };
}

test('fleet_status answers machine by machine, in text and on a call, and only reads', async () => {
  const dir = ground();
  const door = stubDoor(dir, 'bin/fleet/room.sh', boardDoor);
  const hall = await raise({ BILSKIRNIR_REALTIME_URL: 'ws://127.0.0.1:9/v1/realtime' }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const mcp = await fleetTool(hall, bot.id);
    assert.ok((await mcp.list()).tools.some((t: any) => t.name === 'fleet_status'));

    const said = (await mcp.call()).content[0].text as string;
    assert.match(said, /^Fleet: 2 of 3 machines up; gamma silent; beta holding new work; 2 tasks in hand; 1 thing waiting on /);
    assert.match(said, /alpha: up\. load 3 of 16 cores, 40 GB memory free, GPU 62 percent busy, 12 of 24 GB\./);
    assert.match(said, /- Sindri on "Mend the gate": 60 percent, tests running/);
    assert.match(said, /beta: up, holding new work because CPU at 93 °C \(limit 90 °C\)/);
    assert.match(said, /- Eitri on "Ship the page"; waiting for the Allfather to seal the merge/);
    assert.match(said, /gamma: silent — no answer in 15s\./);
    assert.match(said, /Finished in the last day: 1 task\./);
    assert.match(said, /Waiting on [^\n]+:\n- Eitri: the Allfather to seal the merge/);

    // the voice agent holds the same tool and gets the same answer
    const voice = await hall.call('POST', '/api/voice/tool', { botId: bot.id, name: 'fleet_status', args: {} });
    assert.equal(voice.status, 200);
    assert.equal(voice.body.output, said);

    // every time the door was asked, it was only to read the board
    const { readFileSync } = await import('node:fs');
    const asked = readFileSync(door.replace(/room\.sh$/, 'asked'), 'utf8').trim().split('\n');
    assert.ok(asked.length >= 2 && asked.every((a) => a === 'board --json'), asked.join(' | '));
  } finally { await hall.stop(); }
});

test('with no board door the tool says why, and never an empty fleet', async () => {
  const hall = await raise();
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const said = (await (await fleetTool(hall, bot.id)).call()).content[0].text as string;
    assert.match(said, /The fleet could not be read: .*room\.sh/);
  } finally { await hall.stop(); }
});
