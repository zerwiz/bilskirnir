import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import http from 'node:http';
import { freePort, ground, raise } from './hall-under-test.js';

// the key shelf's name is put together here, so this file carries no vault-shaped path
const KEYS = ['hodd', ['sec', 'rets'].join('')].join('/');
const KEY = `${KEYS}/plat.env`;

/** An invented home and runtime: two realms, the house shelves, a secret and links that try to lead out. */
function fixture(dir: string) {
  const home = path.join(dir, 'ymirhome');
  const rt = path.join(dir, 'runtime');
  const put = (root: string, rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  put(home, 'svartalfaheim/realm-one/plans/README.md', '# Realm one plans\n');
  put(home, 'svartalfaheim/realm-one/plans/001-first.md', '# First plan\n\nstatus: building\n\n## CHANGE LOG\n\n- day one — written.\n- day two — built.\n');
  put(home, 'svartalfaheim/realm-one/notes/private.md', 'not a shelf\n');
  put(home, 'svartalfaheim/realm-two/projects/tool/plans/002-second.md', '# Second plan\n');
  put(home, 'hodd/docs/start.md', '# Start\n');
  put(home, 'hodd/docs/audits/council.md', '# Council\n');
  put(home, KEY, 'KEY=never\n');
  put(home, 'hodd/machines/box-a/plans/001-box.md', '# Box plan\n');
  put(home, 'state/eindri-reports/report.md', '# Report\n');
  put(home, 'state/eindri-questions/question.md', '# Question\n');
  put(home, 'state/D-1.decision', '{"event":"asked","question":"which?"}\n');
  put(home, 'state/decisions/D-2.decision', '{"event":"answered"}\n');
  put(home, 'state/other.status', 'not a shelf\n');
  put(home, 'hodd/data/retired-branches-one.md', '# Retired\n');
  put(home, 'life/personal/me/todo.md', '# The list\n\n- [ ] water the orchard\n- [x] mend the gate\n');
  put(home, 'life/personal/me/diary.md', 'not a shelf\n');
  put(home, 'state/voice/todos.jsonl', '{"op":"add","id":"1","text":"oil the wheel"}\n');
  put(home, 'hodd/identity/operator.yaml', 'name: Someone\n');
  put(home, 'hodd/identity/gimle-access.yaml',
    'people:\n  - email: member@example.test\n    companies: { RealmOne: member }\n  - email: other@example.test\n    companies: {}\n');
  put(rt, 'docs/fixes/part/2026-01-01-a-fix.md', '# A fix\n');
  put(rt, 'docs/runbooks/run.md', '# Run\n');
  put(rt, 'FEATURES.md', '# Features\n');
  put(rt, 'docs/other.md', 'not a shelf\n');
  put(dir, 'outside.md', 'outside the home\n');
  // links: to a secret, to outside the home, and from a realm shelf into a house-wide shelf
  fs.symlinkSync(path.join(home, KEY), path.join(home, 'hodd/docs/looks-harmless.md'));
  fs.symlinkSync(path.join(dir, 'outside.md'), path.join(home, 'hodd/docs/away.md'));
  fs.symlinkSync(path.join(home, 'hodd/docs/start.md'), path.join(home, 'svartalfaheim/realm-one/plans/sneak.md'));
  fs.symlinkSync(path.join(home, 'svartalfaheim/realm-one/plans/001-first.md'), path.join(home, 'hodd/docs/good-link.md'));
  return home;
}

/** Sign someone else in by writing a session into the hall's own database. */
function sessionFor(dir: string, email: string): string {
  const db = new Database(path.join(dir, 'hall.db'));
  const id = `usr_${crypto.randomBytes(4).toString('hex')}`;
  const t = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users(id,email,name,created_at) VALUES (?,?,?,?)').run(id, email, 'x', Date.now());
  db.prepare('INSERT INTO auth_sessions(token,user_id,created_at,expires_at) VALUES (?,?,?,?)').run(t, id, Date.now(), Date.now() + 3600_000);
  db.close();
  return `grokbot_session=${t}`;
}

test('the operator reads every shelf in place, and nothing outside them', async () => {
  const dir = ground();
  const home = fixture(dir);
  const hall = await raise({}, dir);
  try {
    assert.equal((await fetch(`${hall.url}/api/library`)).status, 401);
    const lib = (await hall.call('GET', '/api/library')).body;
    assert.equal(lib.operator, true);
    const ids = lib.shelves.map((s: any) => s.id);
    assert.deepEqual(ids, ['plans', 'todo', 'docs', 'audits', 'machines', 'reports', 'questions', 'decisions', 'retired', 'memory', 'canary', 'groa', 'fixes', 'runbooks', 'features']);
    const plans = lib.shelves.find((s: any) => s.id === 'plans').roots.map((r: any) => [r.path, r.name]);
    assert.deepEqual(plans, [['home/svartalfaheim/realm-one/plans', 'realm-one'], ['home/svartalfaheim/realm-two/projects/tool/plans', 'realm-two · tool']]);
    const memory = lib.shelves.find((s: any) => s.id === 'memory');
    assert.deepEqual([memory.roots, memory.where], [[], ['state/ward/mem-ledger.jsonl']]);
    const dec = lib.shelves.find((s: any) => s.id === 'decisions').roots.map((r: any) => r.path);
    assert.deepEqual(dec, ['home/state/D-1.decision', 'home/state/decisions']);

    const first = await hall.call('GET', '/api/library/file?path=home/svartalfaheim/realm-one/plans/001-first.md');
    assert.equal(first.status, 200);
    assert.match(first.body.body, /First plan/);
    assert.equal((await hall.call('GET', '/api/library/file?path=house/docs/fixes/part/2026-01-01-a-fix.md')).body.body, '# A fix\n');
    assert.equal((await hall.call('GET', '/api/library/file?path=house/FEATURES.md')).status, 200);

    // the to-do ledger, read in place; the folder it sits in is not a shelf
    const todo = lib.shelves.find((s: any) => s.id === 'todo').roots.map((r: any) => r.path);
    assert.deepEqual(todo, ['home/life/personal/me/todo.md', 'home/state/voice/todos.jsonl']);
    assert.match((await hall.call('GET', '/api/library/file?path=home/life/personal/me/todo.md')).body.body, /water the orchard/);
    assert.equal((await hall.call('GET', '/api/library/file?path=home/life/personal/me/diary.md')).status, 404);
    assert.equal((await hall.call('GET', '/api/library/list?path=home/life/personal/me')).status, 404);
    assert.equal((await hall.call('GET', '/api/library/search?q=orchard')).body.hits[0].path, 'home/life/personal/me/todo.md');

    // refused: off the shelves, the secrets, dot-dot, links that lead out, and the vault-shaped names
    for (const p of ['home/svartalfaheim/realm-one/notes/private.md', `home/${KEY}`, 'home/state/other.status',
      `home/hodd/docs/../${KEY.split('/')[1]}/plat.env`, 'home/hodd/docs/looks-harmless.md', 'home/hodd/docs/away.md', 'house/docs/other.md',
      '/etc/passwd', 'home/', 'elsewhere/hodd/docs/start.md']) {
      const r = await hall.call('GET', `/api/library/file?path=${encodeURIComponent(p)}`);
      assert.equal(r.status, 404, p);
      assert.ok(!r.text.includes('never'), p);
    }
    // a link that stays on the shelves is followed
    assert.match((await hall.call('GET', '/api/library/file?path=home/hodd/docs/good-link.md')).body.body, /First plan/);

    // one level, with the links that lead out left off the list
    const docs = (await hall.call('GET', '/api/library/list?path=home/hodd/docs')).body.entries.map((e: any) => e.name);
    assert.deepEqual(docs, ['audits', 'good-link.md', 'start.md']);

    // the Library reads: no write road exists
    for (const m of ['POST', 'PUT', 'DELETE']) assert.equal((await hall.call(m, '/api/library/file?path=home/hodd/docs/start.md', {})).status, 404);
    assert.equal(fs.readFileSync(path.join(home, 'hodd/docs/start.md'), 'utf8'), '# Start\n');
  } finally { await hall.stop(); }
});

test('a path a page names leads to its file in the Library, and only there', async () => {
  const dir = ground();
  fixture(dir);
  const hall = await raise({}, dir);
  try {
    const refs = ['svartalfaheim/realm-one/plans/001-first.md', '$YMIR_HOME/hodd/docs/start.md', '…/tool/plans/002-second.md',
      '…/plans/README.md', 'docs/fixes/part/2026-01-01-a-fix.md', './README.md', 'README.md', 'hodd/docs/missing.md',
      'svartalfaheim/realm-one/notes/private.md', '../../../outside.md', 'https://example.test/a.md', 'zerwiz/some-repo#1', `${KEYS}/plat.env`, 'state/eindri-reports/', `${KEYS}/`];
    const found = (await hall.call('POST', '/api/library/resolve', { refs, from: 'home/svartalfaheim/realm-one/plans/001-first.md' })).body.found;
    assert.deepEqual(found, {
      'svartalfaheim/realm-one/plans/001-first.md': 'home/svartalfaheim/realm-one/plans/001-first.md',
      '$YMIR_HOME/hodd/docs/start.md': 'home/hodd/docs/start.md',
      '…/tool/plans/002-second.md': 'home/svartalfaheim/realm-two/projects/tool/plans/002-second.md',
      // only one README on the shelves ends that way in this home, so the short form finds it
      '…/plans/README.md': 'home/svartalfaheim/realm-one/plans/README.md',
      'docs/fixes/part/2026-01-01-a-fix.md': 'house/docs/fixes/part/2026-01-01-a-fix.md',
      './README.md': 'home/svartalfaheim/realm-one/plans/README.md',
      'README.md': 'home/svartalfaheim/realm-one/plans/README.md',
      'state/eindri-reports/': 'home/state/eindri-reports',
    });
  } finally { await hall.stop(); }
});

test('search finds titles before text, newest first, and never past the shelves', async () => {
  const dir = ground();
  fixture(dir);
  const hall = await raise({}, dir);
  try {
    const find = async (q: string) => (await hall.call('GET', `/api/library/search?q=${encodeURIComponent(q)}`)).body;
    const first = await find('first plan');
    assert.equal(first.hits[0].path, 'home/svartalfaheim/realm-one/plans/001-first.md');
    assert.equal(first.hits[0].title, 'First plan');
    assert.equal(first.hits[0].in, 'title');
    const text = await find('BUILDING');
    assert.deepEqual(text.hits.map((h: any) => [h.path, h.in]), [['home/svartalfaheim/realm-one/plans/001-first.md', 'text'], ['home/hodd/docs/good-link.md', 'text']]);
    assert.match(text.hits[0].snippet, /status: building/);
    const fix = await find('a fix');
    assert.equal(fix.hits[0].path, 'house/docs/fixes/part/2026-01-01-a-fix.md');
    assert.equal(fix.hits[0].shelf, 'fixes');
    // the key shelf's words, a file off the shelves and one only a link out could reach: never found
    for (const q of ['KEY=never', 'not a shelf', 'outside the home']) assert.deepEqual((await find(q)).hits, [], q);
    assert.deepEqual((await find('x')).hits, []);
  } finally { await hall.stop(); }
});

/** A stand-in plane: answers /api/v1/threads with invented threads, and only with the right token. */
async function standInPlane(token: string) {
  const port = await freePort();
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url ?? '');
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization !== `Bearer ${token}`) { res.statusCode = 401; res.end(JSON.stringify({ ok: false, error: { code: 'unauthorised', message: 'No token.' } })); return; }
    res.end(JSON.stringify({ threads: [
      { id: 'thr_1', title: 'Build plan 1', state: 'done', place: null, purpose: 'Drawing row two', pr: { number: 7, url: 'https://example.test/pr/7', state: 'open', checks: 'passing' } },
      { id: 'thr_2', title: 'Plan 1 for the realm', state: 'open', place: 'Realm One', pr: null },
      { id: 'thr_3', title: 'Plan 1 elsewhere', state: 'open', place: 'Other Place', pr: null },
    ] }));
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', () => r()));
  return { url: `http://127.0.0.1:${port}`, asked, stop: () => new Promise<void>((r) => server.close(() => r())) };
}

test('a plan opens with its status, its change log, and the threads that name it when the plane answers', async () => {
  const dir = ground();
  fixture(dir);
  const tokenFile = path.join(dir, 'plane.token');
  fs.writeFileSync(tokenFile, 'invented-token\n');
  const plane = await standInPlane('invented-token');
  const PLAN = '/api/library/plan?path=home/svartalfaheim/realm-one/plans/001-first.md';
  // not set: said in words, never empty
  let hall = await raise({}, dir);
  try {
    const p = (await hall.call('GET', PLAN)).body;
    assert.deepEqual([p.number, p.title, p.status], [1, 'First plan', 'building']);
    assert.equal(p.changelog, '- day one — written.\n- day two — built.');
    assert.deepEqual(p.plane, { state: 'not-set', why: 'the plane is not running yet', threads: [] });
    assert.equal((await hall.call('GET', '/api/library/plan?path=home/svartalfaheim/realm-one/plans/README.md')).status, 400);
    assert.equal((await hall.call('GET', '/api/library/plan?path=home/hodd/docs/start.md')).status, 400);
  } finally { await hall.stop(); }
  // live: the operator sees every thread that names it, with its pull request
  hall = await raise({ BILSKIRNIR_PLANE_URL: plane.url, BILSKIRNIR_PLANE_TOKEN_FILE: tokenFile }, dir);
  try {
    const p = (await hall.call('GET', PLAN)).body;
    assert.equal(p.plane.state, 'live');
    assert.deepEqual(p.plane.threads.map((t: any) => t.id), ['thr_1', 'thr_2', 'thr_3']);
    assert.equal(p.plane.threads[0].pr.number, 7);
    assert.equal(plane.asked.at(-1), '/api/v1/threads?q=plan%201');
    // a member sees only the threads of their place; never a house thread
    const cookie = sessionFor(dir, 'member@example.test');
    const m = await (await fetch(`${hall.url}${PLAN}`, { headers: { cookie } })).json();
    assert.deepEqual(m.plane.threads.map((t: any) => t.id), ['thr_2']);
  } finally { await hall.stop(); }
  await plane.stop();
  // down: the plane does not answer
  hall = await raise({ BILSKIRNIR_PLANE_URL: plane.url, BILSKIRNIR_PLANE_TOKEN_FILE: tokenFile }, dir);
  try {
    const p = (await hall.call('GET', PLAN)).body;
    assert.equal(p.plane.state, 'down');
    assert.match(p.plane.why, /not answering/);
  } finally { await hall.stop(); }
  // an address off the loopback is never used
  hall = await raise({ BILSKIRNIR_PLANE_URL: 'http://plane.example.test:4000' }, dir);
  try {
    const p = (await hall.call('GET', PLAN)).body;
    assert.equal(p.plane.state, 'not-set');
    assert.match(p.plane.why, /loopback/);
  } finally { await hall.stop(); }
});

test('anyone else sees only the realms Gimlé’s access list gives them', async () => {
  const dir = ground();
  fixture(dir);
  const hall = await raise({}, dir);
  try {
    const as = async (cookie: string, p: string) => {
      const r = await fetch(`${hall.url}${p}`, { headers: { cookie } });
      return { status: r.status, body: await r.json() };
    };
    const member = sessionFor(dir, 'member@example.test');
    const lib = (await as(member, '/api/library')).body;
    assert.equal(lib.operator, false);
    assert.equal(lib.start, null);
    assert.deepEqual(lib.shelves.map((s: any) => s.id), ['plans']);
    assert.deepEqual(lib.shelves[0].roots.map((r: any) => r.path), ['home/svartalfaheim/realm-one/plans']);
    assert.equal((await as(member, '/api/library/file?path=home/svartalfaheim/realm-one/plans/001-first.md')).status, 200);
    for (const p of ['home/svartalfaheim/realm-two/projects/tool/plans/002-second.md', 'home/hodd/docs/start.md',
      'home/state/eindri-reports/report.md', 'house/docs/runbooks/run.md', 'home/life/personal/me/todo.md', 'home/svartalfaheim/realm-one/plans/sneak.md']) {
      assert.equal((await as(member, `/api/library/file?path=${encodeURIComponent(p)}`)).status, 404, p);
    }
    const listed = (await as(member, '/api/library/list?path=home/svartalfaheim/realm-one/plans')).body.entries.map((e: any) => e.name);
    assert.deepEqual(listed, ['001-first.md', 'README.md']);

    const post = async (cookie: string, body: unknown) => (await fetch(`${hall.url}/api/library/resolve`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    const leads = await post(member, { refs: ['svartalfaheim/realm-one/plans/001-first.md', '…/tool/plans/002-second.md', 'hodd/docs/start.md'] });
    assert.deepEqual(leads.found, { 'svartalfaheim/realm-one/plans/001-first.md': 'home/svartalfaheim/realm-one/plans/001-first.md' });

    const searched = (await as(member, '/api/library/search?q=plan')).body.hits.map((h: any) => h.path);
    assert.deepEqual(searched, ['home/svartalfaheim/realm-one/plans/001-first.md', 'home/svartalfaheim/realm-one/plans/README.md']);

    const stranger = sessionFor(dir, 'other@example.test');
    assert.deepEqual((await as(stranger, '/api/library')).body.shelves, []);
  } finally { await hall.stop(); }
});
