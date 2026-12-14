import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, type Hall } from './hall-under-test.js';

/**
 * plan 259 §15.7, step 1: a bot on the pi engine talks to one `pi --mode rpc` per conversation. pi here is a stand-in
 * that speaks the protocol (fixtures/pi-stub.mjs), so the test needs no model and no network.
 */

const STUB = path.resolve(import.meta.dirname, 'fixtures', 'pi-stub.mjs');
fs.chmodSync(STUB, 0o755);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function until<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 45_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

async function say(hall: Hall, botId: string, text: string) {
  const n = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.length;
  await hall.call('POST', `/api/bots/${botId}/messages`, { text });
  return until(`an answer to "${text}"`, async () => {
    const rows = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.slice(n);
    const last = rows.filter((r: any) => (r.body.type === 'message' && r.body.role === 'assistant' && !r.body.streaming) || r.body.type === 'notice').pop();
    const live = (await hall.call('GET', '/api/bots')).body;
    return last && !(live.live?.[botId]?.isRunning) ? rows : null;
  });
}

// pi is given a trimmed environment, so the stand-in writes its log into the agent's pi folder
const argvLog = (dir: string, botId: string) => fs.readFileSync(path.join(dir, 'pi', botId, 'agent', 'stub-argv.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('a pi bot answers through pi, draws its tool steps, resumes after a kill, and stops when quiet', async () => {
  const dir = ground();
  const hall = await raise({ PI_BIN: STUB, PI_ENGINES_DIR: path.join(dir, 'pi'), BILSKIRNIR_PI_IDLE_MS: '5000' }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.equal((await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'nowhere' })).status, 400);
    const sw = await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'pi' });
    assert.equal(sw.status, 200, sw.text);
    assert.equal(sw.body.engine.engine, 'pi');
    assert.equal(sw.body.engine.status, 'ready');
    assert.equal(sw.body.engine.pi.running, false, 'pi starts on the first message, not before');

    // the first message starts pi; the answer streams in, and the tool call is a step
    let rows = await say(hall, bot.id, 'first, with a tool');
    const step = rows.find((r: any) => r.body.type === 'tool-call');
    assert.ok(step, 'the tool call is drawn as a step');
    assert.equal(step.body.name, 'bash');
    assert.equal(step.body.label, 'Running commands');
    assert.equal(step.body.status, 'done');
    const answer = rows.filter((r: any) => r.body.type === 'message' && r.body.role === 'assistant').pop();
    assert.match(answer.body.text, /^heard "first, with a tool" on stub\/default at medium, after 0 earlier$/);

    let info = (await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine;
    assert.equal(info.pi.running, true);
    const pid = info.pi.pid as number;
    assert.ok(alive(pid));
    const first = argvLog(dir, bot.id)[0].argv as string[];
    for (const a of ['--mode', 'rpc', '-ne', '--agent-dir', '--session-dir', '--append-system-prompt']) assert.ok(first.includes(a), `pi is started with ${a}`);
    assert.ok(!first.includes('--session'), 'a new conversation opens no old session');
    // the allowlist covers MCP tools too: the hall's read-only fleet and calls tools are named, and no other hall tool
    assert.deepEqual(first[first.indexOf('--tools') + 1].split(',').filter((t) => t.startsWith('mcp__')), ['mcp__hq__fleet_status', 'mcp__hq__my_calls']);
    const mcp = JSON.parse(fs.readFileSync(path.join(dir, 'pi', bot.id, 'agent', 'mcp.json'), 'utf8'));
    assert.deepEqual(Object.keys(mcp.mcpServers), ['hq'], 'pi reaches the hall\'s own tools and no other server');
    assert.equal(fs.statSync(path.join(dir, 'pi', bot.id, 'agent', 'mcp.json')).mode & 0o777, 0o600);

    // the same pi answers the next message, with the conversation so far
    rows = await say(hall, bot.id, 'second');
    assert.match(rows.filter((r: any) => r.body.type === 'message' && r.body.role === 'assistant').pop().body.text, /after 1 earlier$/);
    assert.equal(argvLog(dir, bot.id).length, 1, 'one pi per conversation');

    // a killed pi: the next message starts it again on the same session file, and the conversation is whole
    process.kill(pid, 'SIGKILL');
    await until('pi to be seen gone', async () => !(await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine.pi.running);
    rows = await say(hall, bot.id, 'third, after the kill');
    assert.match(rows.filter((r: any) => r.body.type === 'message' && r.body.role === 'assistant').pop().body.text, /after 2 earlier$/);
    const second = argvLog(dir, bot.id)[1].argv as string[];
    assert.ok(second.includes('--session'), 'the restarted pi opens the conversation\'s session file');

    // a model error is said in the room, not swallowed
    rows = await say(hall, bot.id, 'please fail');
    assert.ok(rows.some((r: any) => r.body.type === 'notice' && /the stub provider refused/.test(r.body.text)));

    // a quiet conversation's pi stops by itself and its memory is freed
    info = (await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine;
    const pid2 = info.pi.pid as number;
    assert.ok(info.pi.stopsAt > Date.now());
    await until('the quiet stop', async () => !alive(pid2));
    info = (await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine;
    assert.equal(info.pi.running, false);
    assert.equal(info.pi.lastStop.reason, 'idle');

    // a new conversation gets its own pi; the old one's is closed
    await say(hall, bot.id, 'wake');
    const pid3 = (await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine.pi.pid as number;
    await hall.call('POST', `/api/bots/${bot.id}/fresh`);
    await until('the old conversation\'s pi to close', async () => !alive(pid3));
    rows = await say(hall, bot.id, 'new conversation');
    assert.match(rows.filter((r: any) => r.body.type === 'message' && r.body.role === 'assistant').pop().body.text, /after 0 earlier$/);

    // back to Hermes: the switch is one control, and pi is closed
    const pid4 = (await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine.pi.pid as number;
    const back = await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'hermes' });
    assert.equal(back.body.engine.engine, 'hermes');
    await until('pi to close on the move to Hermes', async () => !alive(pid4));
  } finally {
    await hall.stop();
  }
});

test('a plain pi agent gets no tool allowlist, so it keeps every one of the hall\'s own tools', async () => {
  const dir = ground();
  const hall = await raise({ PI_BIN: STUB, PI_ENGINES_DIR: path.join(dir, 'pi') }, dir);
  try {
    const bot = (await hall.call('POST', '/api/bots', { name: 'Plain' })).body.bot;
    assert.ok(!bot.tools.includes('file') && !bot.tools.includes('terminal'), 'a new agent holds no file and no shell tools');
    const sw = await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'pi' });
    assert.equal(sw.status, 200, sw.text);
    await say(hall, bot.id, 'hello');
    const argv = argvLog(dir, bot.id)[0].argv as string[];
    assert.ok(argv.includes('--no-builtin-tools'), 'no built-in pi tools');
    assert.ok(!argv.includes('--tools'), 'no allowlist, which would hide the hall\'s other tools');
  } finally { await hall.stop(); }
});

test('the hall closes every pi when it stops', async () => {
  const dir = ground();
  const hall = await raise({ PI_BIN: STUB, PI_ENGINES_DIR: path.join(dir, 'pi') }, dir);
  let pid = 0;
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'pi' });
    await say(hall, bot.id, 'hello');
    pid = (await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine.pi.pid;
    assert.ok(alive(pid));
  } finally {
    await hall.stop(); // SIGKILL of the hall: pi's stdin closes, and pi leaves
  }
  await until('pi to leave with the hall', async () => !alive(pid));
});
