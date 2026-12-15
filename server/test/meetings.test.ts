/** /api/meetings: the operator alone, what it refuses before the door, and what reaches the door. The door is a stub. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, stubDoor } from './hall-under-test.js';

const DOOR = 'systems/snotra/services/vexa/meetings.sh';

test('a runtime without the door is said in words', async () => {
  const hall = await raise();
  try {
    const r = await hall.call('GET', '/api/meetings');
    assert.equal(r.status, 503);
    assert.match(r.body.error, /not in this machine/);
  } finally { await hall.stop(); }
});

test('send, stop and read go to the door; bad orders do not', async () => {
  const dir = ground();
  const ran = path.join(dir, 'ran');
  stubDoor(dir, DOOR, `printf '%s\\n' "$*" >> '${ran}'; echo '{"id":"m1"}'`);
  const hall = await raise({}, dir);
  try {
    for (const url of ['', 'http://meet.example.test/a', 'file:///etc/passwd', 'https://a b']) {
      assert.equal((await hall.call('POST', '/api/meetings/send', { url })).status, 400, url);
    }
    assert.equal((await hall.call('POST', '/api/meetings/send', { url: 'https://meet.example.test/a', title: '--workspace' })).status, 400);
    assert.equal((await hall.call('GET', '/api/meetings/-x')).status, 400);
    assert.equal(fs.existsSync(ran), false, 'no refused order reached the door');

    assert.equal((await hall.call('POST', '/api/meetings/send', { url: 'https://meet.example.test/a', title: 'Plan', confidential: true })).status, 200);
    assert.equal((await hall.call('POST', '/api/meetings/m1/stop', {})).status, 200);
    assert.equal((await hall.call('GET', '/api/meetings/m1')).status, 200);
    assert.deepEqual(fs.readFileSync(ran, 'utf8').trim().split('\n'), [
      'send https://meet.example.test/a --classification confidential --title Plan', 'stop m1', 'show m1',
    ]);
    // another page's order is not passed on
    const cookie = ((await fetch(`${hall.url}/api/auth/me`)).headers.get('set-cookie') ?? '').split(';')[0];
    const forged = await fetch(`${hall.url}/api/meetings/m1/stop`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', origin: 'https://other.example.test' }, body: '{}' });
    assert.equal(forged.status, 403);
  } finally { await hall.stop(); }
});
