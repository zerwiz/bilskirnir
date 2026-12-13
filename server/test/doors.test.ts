import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { freePort, ground, raise, stubDoor } from './hall-under-test.js';

const doors = (body: any) => Object.fromEntries(body.doors.map((d: any) => [d.id, d]));

test('with the hands stopped the page says they are down and why, and up when they answer', async () => {
  const dir = ground();
  stubDoor(dir, 'bin/voice/voice-toolbox.py', '');
  const port = await freePort();
  const quiet = await freePort();
  const nowhere = `http://127.0.0.1:${quiet}`;
  const hall = await raise({ BILSKIRNIR_HANDS_URL: `http://127.0.0.1:${port}`, BILSKIRNIR_MCP_GATEWAY: nowhere, BILSKIRNIR_KOKORO_URL: nowhere, BILSKIRNIR_REALTIME_URL: `ws://127.0.0.1:${quiet}` }, dir);
  const toolbox = http.createServer((_q, a) => { a.setHeader('content-type', 'application/json'); a.end('{"tools":[]}'); });
  try {
    const down = doors((await hall.call('GET', '/api/doors')).body);
    assert.equal(down.hands.state, 'down');
    assert.match(down.hands.detail, /hands are down: Rödd is not running/);
    assert.equal(down.hands.raise, 'ymir-app rodd');
    assert.equal(down.records.state, 'not-set-up');
    assert.equal(down.composio.state, 'not-set-up');

    await new Promise<void>((r) => toolbox.listen(port, '127.0.0.1', () => r()));
    assert.equal((toolbox.address() as AddressInfo).port, port);
    assert.equal(doors((await hall.call('GET', '/api/doors')).body).hands.state, 'up');
  } finally { toolbox.close(); await hall.stop(); }
});

test('each door is checked on its own button: the bell sends a test notice, Gimlé reads its tokens, Composio names its key', async () => {
  const dir = ground();
  const said = `${dir}/bell-args`;
  stubDoor(dir, 'bin/notify/send.sh', `printf '%s\\n' "$@" > '${said}'`);
  const gimle = `${dir}/gimle`;
  fs.mkdirSync(gimle, { recursive: true });
  fs.writeFileSync(`${gimle}/enrol.py`, 'import json\nprint(json.dumps({"rows": [{"harness": "hermes", "state": "ok", "why": "whole", "expires": "2099-01-01"}, {"harness": "codex", "state": "fail", "why": "no token file"}]}))\n');
  const board = http.createServer((_q, a) => a.end('{}'));
  await new Promise<void>((r) => board.listen(0, '127.0.0.1', () => r()));
  const hall = await raise({ BILSKIRNIR_BELL: '1', GIMLE_ENROL_DIR: gimle, GIMLE_DOOR: `http://127.0.0.1:${(board.address() as AddressInfo).port}/mcp` }, dir);
  try {
    const bell = (await hall.call('POST', '/api/doors/bell/check', {})).body;
    assert.equal(bell.ok, true, bell.answer);
    assert.match(bell.answer, /Sent a test notice/);
    const args = fs.readFileSync(said, 'utf8');
    assert.match(args, /--severity\nHIGH/);
    assert.match(args, /bilskirnir:bell-test:/);

    const g = (await hall.call('POST', '/api/doors/gimle/check', {})).body;
    assert.equal(g.ok, true, g.answer);
    assert.match(g.answer, /Whole tokens: hermes \(until 2099-01-01\)\./);
    assert.match(g.answer, /Not whole: codex \(no token file\)\./);
    assert.match(g.answer, /The board answers\./);

    const c = (await hall.call('POST', '/api/doors/composio/check', {})).body;
    assert.equal(c.ok, false);
    assert.match(c.answer, /needs your Composio key: set COMPOSIO_API_KEY/);

    const e = (await hall.call('POST', '/api/doors/engine/check', {})).body;
    assert.equal(e.ok, false);
    assert.equal(e.door.state, 'down');

    assert.equal((await hall.call('POST', '/api/doors/nowhere/check', {})).status, 404);
    const form = await fetch(`${hall.url}/api/doors/bell/check`, { method: 'POST', headers: { cookie: (await fetch(`${hall.url}/api/auth/me`)).headers.get('set-cookie')!.split(';')[0], 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(form.status, 415);
  } finally { board.close(); await hall.stop(); }
});
