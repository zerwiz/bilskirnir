import assert from 'node:assert/strict';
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
