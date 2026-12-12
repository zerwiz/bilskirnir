import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { ground, raise } from './hall-under-test.js';

/** An invented home: two realms with a plan each, one house-wide doc, an operator file and an access list. */
function home(dir: string) {
  const h = path.join(dir, 'ymirhome');
  const put = (rel: string, body: string) => { fs.mkdirSync(path.dirname(path.join(h, rel)), { recursive: true }); fs.writeFileSync(path.join(h, rel), body); };
  put('svartalfaheim/north-wind/plans/001-a.md', '# A\n');
  put('svartalfaheim/south-moor/plans/002-b.md', '# B\n');
  put('hodd/docs/house.md', '# House\n');
  put('hodd/identity/operator.yaml', 'name: The keeper\nemail: keeper@example.test\nemail_second: Keeper.Two@Example.Test\n');
  put('hodd/identity/gimle-access.yaml', 'people:\n  - email: Guest@Example.Test\n    companies: { NorthWind: member }\n  - email: nowhere@example.test\n    companies: { NoSuchPlace: admin }\n');
  return h;
}

function signIn(dir: string, email: string): string {
  const db = new Database(path.join(dir, 'hall.db'));
  // one user per address, made the first time it signs in
  const known = db.prepare('SELECT id FROM users WHERE email=?').get(email) as { id: string } | undefined;
  const id = known?.id ?? `usr_${crypto.randomBytes(4).toString('hex')}`;
  const t = crypto.randomBytes(16).toString('hex');
  if (!known) db.prepare('INSERT INTO users(id,email,name,created_at) VALUES (?,?,?,?)').run(id, email, 'x', Date.now());
  db.prepare('INSERT INTO auth_sessions(token,user_id,created_at,expires_at) VALUES (?,?,?,?)').run(t, id, Date.now(), Date.now() + 3600_000);
  db.close();
  return `grokbot_session=${t}`;
}

test('access is read from the home on every request: the operator file, the access list, and a broken list fails closed', async () => {
  const dir = ground();
  const h = home(dir);
  const hall = await raise({}, dir);
  try {
    const lib = async (email: string) => (await fetch(`${hall.url}/api/library`, { headers: { cookie: signIn(dir, email) } })).json();
    const ids = (l: any) => l.shelves.map((s: any) => s.id);

    // the operator by the home's operator file, either address, any case
    for (const e of ['keeper@example.test', 'keeper.two@example.test']) {
      const l = await lib(e);
      assert.equal(l.operator, true, e);
      assert.ok(ids(l).includes('docs'), e);
      assert.equal(l.realms, null);
    }
    // a guest by Gimlé's access list, any case, the place matched to its realm folder without punctuation
    const g = await lib('guest@example.test');
    assert.deepEqual([g.operator, g.realms, g.start, ids(g)], [false, ['north-wind'], null, ['plans']]);
    assert.deepEqual(g.shelves[0].roots.map((r: any) => r.path), ['home/svartalfaheim/north-wind/plans']);
    // a place with no realm folder opens nothing
    assert.deepEqual((await lib('nowhere@example.test')).shelves, []);

    // a change to the list is seen at once, with no restart
    const list = path.join(h, 'hodd/identity/gimle-access.yaml');
    fs.writeFileSync(list, 'people:\n  - email: guest@example.test\n    companies: { SouthMoor: member }\n');
    const moved = await lib('guest@example.test');
    assert.deepEqual(moved.realms, ['south-moor']);
    // a broken list opens nothing, and the hall keeps answering
    fs.writeFileSync(list, 'people: [ this is: not yaml\n');
    const broken = await lib('guest@example.test');
    assert.deepEqual([broken.operator, broken.shelves], [false, []]);
    const f = await fetch(`${hall.url}/api/library/file?path=home/svartalfaheim/north-wind/plans/001-a.md`, { headers: { cookie: signIn(dir, 'guest@example.test') } });
    assert.equal(f.status, 404);
    // the operator is not touched by a broken access list
    assert.equal((await lib('keeper@example.test')).operator, true);
  } finally { await hall.stop(); }
});
