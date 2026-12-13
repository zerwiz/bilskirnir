import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise } from './hall-under-test.js';

const THROUGH_THE_HALL = { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'hall.example.test' };

test('the phone app is served only to a signed-in person, with its version', async () => {
  const dir = ground();
  const shelf = path.join(dir, 'android'); // beside the hall's database
  const hall = await raise({}, dir);
  try {
    // nothing copied in yet
    assert.deepEqual((await hall.call('GET', '/api/android/latest')).body, { version: null });
    assert.equal((await hall.call('GET', '/api/android/apk')).status, 404);

    fs.mkdirSync(shelf, { recursive: true });
    fs.writeFileSync(path.join(shelf, 'bilskirnir-android.apk'), 'not really an apk');
    fs.writeFileSync(path.join(shelf, 'version'), '9.9.9\n');
    assert.deepEqual((await hall.call('GET', '/api/android/latest')).body, { version: '9.9.9' });
    const got = await hall.call('GET', '/api/android/apk');
    assert.equal(got.status, 200);
    assert.equal(got.text, 'not really an apk');
    assert.equal(got.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.match(got.headers.get('content-disposition') ?? '', /bilskirnir-android\.apk/);

    // nobody named, through a proxy: neither the file nor its version
    for (const p of ['/api/android/apk', '/api/android/latest'])
      assert.equal((await fetch(`${hall.url}${p}`, { headers: THROUGH_THE_HALL })).status, 401, p);
    // a phone browser with no session here, just signed in at the hall
    const first = await fetch(`${hall.url}/api/android/apk`, { headers: { ...THROUGH_THE_HALL, 'remote-email': 'guest@example.test' } });
    assert.equal(first.status, 200);
    assert.equal(await first.text(), 'not really an apk');
  } finally { await hall.stop(); }
});
