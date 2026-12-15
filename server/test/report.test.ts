/** POST /api/report: only the operator, only from the hall's own page, through one door. The door here is a stand-in. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, stubDoor } from './hall-under-test.js';

test('a report reaches the problem register door, and a forged or empty one does not', async () => {
  const dir = ground();
  const home = path.join(dir, 'ymirhome', 'hodd', 'identity');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'operator.yaml'), 'name: The keeper\nemail: operator@example.test\n');
  const got = path.join(dir, 'argv');
  stubDoor(dir, 'bin/records/report-problem.sh', `printf '%s\\n' "$@" >> '${got}'\necho 'filed P-0007'`);
  const hall = await raise({}, dir);
  try {
    const cookie = ((await fetch(`${hall.url}/api/auth/me`)).headers.get('set-cookie') ?? '').split(';')[0];
    const post = async (headers: Record<string, string>, body: unknown) => {
      const r = await fetch(`${hall.url}/api/report`, { method: 'POST', headers: { cookie, ...headers }, body: JSON.stringify(body) });
      return { status: r.status, body: (await r.json()) as any };
    };
    const json = { 'content-type': 'application/json' };
    assert.equal((await post({ 'content-type': 'text/plain' }, { text: 'x' })).status, 403);
    assert.equal((await post({ ...json, origin: 'https://other.example.test' }, { text: 'x' })).status, 403);
    assert.equal((await post(json, { text: '  ' })).status, 400);
    assert.ok(!fs.existsSync(got));
    const ok = await post(json, { page: 'Bilskirnir', text: 'the button does nothing; $(touch /nowhere)' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.said, 'filed P-0007 — the arm holder is woken');
    assert.deepEqual(fs.readFileSync(got, 'utf8').trim().split('\n'), ['--page', 'Bilskirnir', '--text', 'the button does nothing; $(touch /nowhere)']);
  } finally { await hall.stop(); }
});
