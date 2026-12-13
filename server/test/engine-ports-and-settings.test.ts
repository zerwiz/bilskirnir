import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { freePort, ground, raise, type Hall } from './hall-under-test.js';
import { gatewaysUnder } from '../src/engine-port.js';

/**
 * plan 421 parts 3, 4 and 4b, on fenced ground with a stand-in Hermes (fixtures/hermes-stub.mjs):
 *  - a test hall never counts its gateway ports from the live hall's 8650
 *  - a stranger on a bot's port is never spoken to and never stopped; the bot moves to a free port and the panel says so
 *  - the engine panel carries the bot's own Hermes model, provider address and fallback, and never a key or a token
 *  - the bot's capabilities (MCP servers, toolsets, skills) are read, with no address, token or env value in them
 *  - every gateway started on the ground is gone when the hall stops
 */

const STUB = path.resolve(import.meta.dirname, 'fixtures', 'hermes-stub.mjs');
fs.chmodSync(STUB, 0o755);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const isLinux = fs.existsSync('/proc/net/tcp');

async function until<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}

test('a test hall never counts its gateway ports from the live hall\'s 8650', async () => {
  process.env.SESSION_SECRET ??= 'test-secret';
  const { enginePortBaseFor, isTestHall } = await import('../src/env.js');
  const tmp = path.join(os.tmpdir(), 'some-hall');
  assert.equal(isTestHall({}, [path.join(tmp, 'hall.db')]), true, 'a database under the temp folder is a test hall');
  assert.equal(isTestHall({ NODE_ENV: 'test' }, ['/srv/hall/data/grokbot.db']), true);
  assert.equal(isTestHall({ BILSKIRNIR_TEST_HALL: '1' }, ['/srv/hall/data/grokbot.db']), true);
  assert.equal(isTestHall({}, ['/srv/hall/data/grokbot.db', '/srv/hall/data/engines']), false, 'the live hall is not');
  const testBase = enginePortBaseFor({}, { db: path.join(tmp, 'hall.db'), engines: path.join(tmp, 'engines') });
  assert.ok(testBase >= 39000 && testBase < 56000, `a test hall's base is its own: ${testBase}`);
  assert.equal(enginePortBaseFor({}, { db: '/srv/hall/data/grokbot.db', engines: '/srv/hall/data/engines' }), 8650, 'the live hall keeps 8650');
  assert.equal(enginePortBaseFor({ ENGINE_PORT_BASE: '41000' }, { db: path.join(tmp, 'hall.db'), engines: path.join(tmp, 'engines') }), 41000, 'ENGINE_PORT_BASE wins');
});

test('a stranger on a bot\'s port is never spoken to; the bot moves, the panel shows its Hermes settings and capabilities, and the stop reaps every gateway', { skip: !isLinux && 'reads /proc' }, async () => {
  const dir = ground();
  // the primary's Hermes config, which a new bot starts from: a model with a key, and an address carrying a user and a token
  fs.writeFileSync(path.join(dir, 'hermes', 'config.yaml'), [
    'model:',
    '  default: stub-model',
    '  provider: custom',
    '  base_url: http://someone:pw-SECRET@127.0.0.1:9/v1?token=tok-SECRET',
    '  api_key: plain-SECRET-words',
    'fallback_providers:',
    '  - provider: custom',
    '    model: small-local',
    '    base_url: http://127.0.0.1:8/v1',
    '    key_env: BILSKIRNIR_FALLBACK_API_KEY',
    '',
  ].join('\n'));
  const base = await freePort();
  let stranger: ReturnType<typeof spawn> | null = null;
  let hall: Hall | null = null;
  try {
    hall = await raise({ HERMES_BIN: STUB, ENGINE_PORT_BASE: String(base) }, dir);
    const made = await hall.call('POST', '/api/bots', { name: 'News' });
    assert.equal(made.status, 200, made.text);
    const bot = made.body.bot;
    const home = path.join(dir, 'engines', bot.id);
    const portOf = () => Number(/API_SERVER_PORT=(\d+)/.exec(fs.readFileSync(path.join(home, '.env'), 'utf8'))?.[1]);

    // its own gateway comes up on the hall's first port
    await until('the bot\'s own gateway', async () => {
      const e = (await hall!.call('GET', `/api/bots/${bot.id}/engine`)).body.engine;
      return e.status === 'ready' ? e : null;
    });
    assert.equal(portOf(), base);

    // the incident: its gateway goes down, and another program takes its port
    const ownPid = JSON.parse(fs.readFileSync(path.join(home, 'gateway.pid'), 'utf8')).pid;
    process.kill(ownPid, 'SIGTERM');
    await until('the bot\'s gateway to stop', async () => !alive(ownPid));
    const strangerHome = path.join(dir, 'stranger-home');
    fs.mkdirSync(strangerHome, { recursive: true });
    stranger = spawn(process.execPath, [STUB, 'gateway', 'run'], { env: { ...process.env, HERMES_HOME: strangerHome, STUB_PORT: String(base), STUB_KEY: 'not-the-bots-key' }, stdio: 'ignore', detached: true });
    await until('the stranger to listen', async () => (await fetch(`http://127.0.0.1:${base}/health`).then((r) => r.ok).catch(() => false)));
    fs.rmSync(path.join(strangerHome, 'stub-hits.log'), { force: true });   // our own probe above is not the hall's

    // a provider name the catalog uses but Hermes does not know is on the bot (as choosing a local model leaves it)
    assert.equal((await hall.call('PATCH', `/api/bots/${bot.id}/engine`, { provider: 'llama-swap', model: 'stub-model' })).status, 200);

    // a message to the bot: it must reach the bot's own gateway on a new port, never the stranger
    await hall.call('POST', `/api/bots/${bot.id}/messages`, { text: 'hello' });
    const moved = await until('the bot on a free port', async () => {
      const e = (await hall!.call('GET', `/api/bots/${bot.id}/engine`)).body.engine;
      return e.status === 'ready' && portOf() !== base ? e : null;
    });
    assert.match(moved.notice ?? '', new RegExp(`Port ${base} is held by another program.*moved to port ${portOf()}`), 'the panel names the held port and the move');
    await until('the message at the bot\'s own gateway', async () => /POST \/v1\/(runs|responses)/.test(fs.readFileSync(path.join(home, 'stub-hits.log'), 'utf8')));
    const run = fs.readFileSync(path.join(home, 'stub-hits.log'), 'utf8').split('\n').find((l) => /^POST \/v1\/(runs|responses)/.test(l)) ?? '';
    assert.doesNotMatch(run, /"provider"/, 'a turn names no provider when the bot\'s Hermes config names its own address');
    assert.equal(fs.existsSync(path.join(strangerHome, 'stub-hits.log')) ? fs.readFileSync(path.join(strangerHome, 'stub-hits.log'), 'utf8') : '', '', 'the stranger was never spoken to');
    assert.ok(alive(stranger.pid!), 'the stranger was not stopped by the hall');

    // part 4: the bot's own Hermes settings, with no key, password or token
    const raw = (await hall.call('GET', `/api/bots/${bot.id}/engine`)).text;
    const engine = JSON.parse(raw).engine;
    assert.deepEqual(engine.hermes, { found: true, model: 'stub-model', provider: 'custom', baseUrl: 'http://127.0.0.1:9/v1', fallback: { model: 'small-local', provider: 'custom', baseUrl: 'http://127.0.0.1:8/v1' } });
    assert.doesNotMatch(raw, /SECRET/, 'no key, password or token reaches the panel');

    // part 4b: what it can use
    const capsRaw = (await hall.call('GET', `/api/bots/${bot.id}/capabilities`)).text;
    const caps = JSON.parse(capsRaw).capabilities;
    assert.equal(caps.engine, 'hermes');
    assert.equal(caps.running, true);
    const mcp = Object.fromEntries(caps.mcp.map((m: any) => [m.name, m]));
    assert.deepEqual({ status: mcp.hq.status, tools: mcp.hq.tools, transport: mcp.hq.transport }, { status: 'connected', tools: 3, transport: 'http' });
    assert.equal(mcp.well.status, 'failing');
    assert.match(mcp.well.note, /answered 530/);
    assert.ok(mcp.house && mcp.house.transport === 'program', 'the house hands are listed as a program');
    assert.deepEqual(caps.toolsets.find((t: any) => t.name === 'web'), { name: 'web', enabled: true, tools: 2 });
    assert.deepEqual(caps.skills.find((s: any) => s.name === 'arxiv'), { name: 'arxiv', category: 'research', enabled: true });
    assert.doesNotMatch(capsRaw, /SECRET|https?:\/\/|token=|Bearer|HQ_APPROVAL/i, 'no address, token or env value in the capabilities');
  } finally {
    await hall?.stop();
  }
  // every gateway the ground saw is gone: the bot's (both starts) and the stranger the test raised
  assert.deepEqual(gatewaysUnder(dir), [], 'no gateway outlives its test hall');
  if (stranger?.pid) assert.equal(alive(stranger.pid), false);
});
