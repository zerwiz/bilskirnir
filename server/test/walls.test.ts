import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import YAML from 'yaml';
import { bootRefusal, isLoopbackHost, storedTools, PLAIN_TOOLSETS } from '../src/lib/walls.js';
import { freePort, ground, hallEnv, raise, start } from './hall-under-test.js';

test('loopback names are loopback, anything else is not', () => {
  for (const h of ['127.0.0.1', '127.9.9.9', 'localhost', '::1', '[::1]']) assert.equal(isLoopbackHost(h), true, h);
  for (const h of ['0.0.0.0', '::', '192.0.2.4', '127.0.0.1.example.com', 'hall.example', '']) assert.equal(isLoopbackHost(h), false, h);
  assert.equal(bootRefusal('0.0.0.0', ''), null);
});

test('the server refuses by name to start on 0.0.0.0 with LOCAL_OPERATOR', async () => {
  const { child, said } = start(hallEnv(ground(), await freePort(), { HOST: '0.0.0.0' }));
  const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
  const code = await new Promise((r) => child.once('exit', r));
  clearTimeout(timer);
  assert.notEqual(code, 0);
  assert.match(said(), /Refusing to start: LOCAL_OPERATOR is set and HOST is "0\.0\.0\.0"/);
});

test('an unreadable tool setting never widens an agent', () => {
  assert.deepEqual(storedTools('nonsense'), PLAIN_TOOLSETS);
  assert.equal(storedTools(null), null);
});

test('a new plain agent has no terminal or file tools; the first agent keeps them; the list is a setting', async () => {
  const hall = await raise({ BILSKIRNIR_DEFAULT_ENGINE: 'hermes' }); // a Hermes home is what is judged here
  try {
    const first = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.ok(first.tools.includes('terminal') && first.tools.includes('file'));
    assert.equal(first.toolsEditable, false);
    assert.equal((await hall.call('PATCH', `/api/bots/${first.id}`, { tools: ['web'] })).status, 400);

    const made = (await hall.call('POST', '/api/bots', { name: 'Plain' })).body.bot;
    assert.deepEqual(made.tools, PLAIN_TOOLSETS);
    const config = () => YAML.parse(fs.readFileSync(path.join(hall.dir, 'engines', made.id, 'config.yaml'), 'utf8'));

    const changed = await hall.call('PATCH', `/api/bots/${made.id}`, { tools: ['web', 'terminal'] });
    assert.equal(changed.status, 200, changed.text);
    assert.deepEqual(config().platform_toolsets.api_server, ['web', 'terminal']);
    await hall.call('PATCH', `/api/bots/${made.id}`, { tools: PLAIN_TOOLSETS });
    assert.deepEqual(config().platform_toolsets.api_server, PLAIN_TOOLSETS);

    for (const bad of [[], ['root'], 'web']) assert.equal((await hall.call('PATCH', `/api/bots/${made.id}`, { tools: bad })).status, 400);
  } finally { await hall.stop(); }
});
