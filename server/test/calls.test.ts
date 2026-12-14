/**
 * Your calls (/api/calls): the four sources read into one list, an answer written back to its own source, committed
 * through the home door and told to the arm. The home, the doors and every row here are invented.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import Database from 'better-sqlite3';
import { addToLog, sectionItems, setRow } from '../src/calls.js';
import { ground, raise, stubDoor, type Hall } from './hall-under-test.js';

const PLAN = 'svartalfaheim/realm/projects/demo/plans/7-the-demo.md';
const MASTER = 'hodd/docs/masterplan.md';
const REGISTER = 'hodd/reports/problems/demo.md';
let hall: Hall;
let dir: string;

const home = (file: string) => path.join(dir, 'ymirhome', file);
const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(home(file)), { recursive: true }); fs.writeFileSync(home(file), text); };
const text = (file: string) => fs.readFileSync(home(file), 'utf8');
const said = () => { try { return fs.readFileSync(path.join(dir, 'doors.log'), 'utf8'); } catch { return ''; } };

before(async () => {
  dir = ground();
  put('hodd/identity/operator.yaml', 'name: The keeper\nemail: operator@example.test\n');
  put(MASTER, [
    '# Masterplan', '', '## Open calls', '',
    'call[2]{id,question,options,recommend,blocks,ref,from,machine,state,answer}:',
    '  "C-001","Paint the door blue or green?","Blue|Green","Green — it matches","the door","P-1","the demo list","","open",""',
    '  "C-002","Already settled?","Yes|No","","","","","","answered","Yes"', '',
    '## CHANGE LOG', '', '- **2026-01-01** — opened.', '',
  ].join('\n'));
  put(REGISTER, [
    '# Problems', '', 'row[4]{id,found,where,what,evidence,owner,state,plan,guard}:',
    '  "P-2","2026-01-01","box-b","an older row under the same id","ls","box-b","fixed","none","none"',
    '  "P-1","2026-01-02","box-a","the door is unpainted","ls","the Allfather","open","none","none"',
    '  "P-2","2026-01-02","box-a","the gate squeaks","listen","the Allfather","open","7","none"',
    '  "P-3","2026-01-02","box-a","a worker\'s own fault","ls","box-a","open","none","none"', '',
  ].join('\n'));
  put(PLAN, [
    '# 7 - demo', 'Status: building', '', '## 5. Questions for the Allfather', '',
    '1. Should the lamp burn all night? Recommended: no,', '   only till dawn.',
    '2. ~~Old question~~ answered long ago', '', '## 6. Done means', '', '1. not a question for anyone', '',
  ].join('\n'));
  put('svartalfaheim/realm/projects/demo/plans/8-closed.md', '# 8\nStatus: done\n\n## For the Allfather\n\n1. A question nobody needs now?\n');
  put('state/D-0001.decision', JSON.stringify({ event: 'asked', question: 'Name the boat?', recommend: 'Naglfar', why: 'it fits', blocks: ['errand-x'] }) + '\n');
  fs.mkdirSync(home('.git'), { recursive: true });
  const log = `echo "$(basename "$0") $*" >> "${path.join(dir, 'doors.log')}"`;
  stubDoor(dir, 'bin/vault/home-sync.sh', log);
  stubDoor(dir, 'bin/voice/rodd-arm.sh', log);
  stubDoor(dir, 'bin/agents/decision.sh', log);
  hall = await raise({}, dir);
});
after(async () => { await hall?.stop(); });

const list = async () => (await hall.call('GET', '/api/calls')).body.calls as any[];

test('the list holds every open call once, each with its source', async () => {
  const calls = await list();
  assert.deepEqual(calls.map((c) => c.kind), ['call', 'decision', 'register', 'section']);
  const [table, decision, register, section] = calls;
  assert.equal(table.id, 'C-001');
  assert.deepEqual(table.options, ['Blue', 'Green']);
  assert.equal(table.source, MASTER);
  assert.equal(decision.blocks, 'errand-x');
  assert.equal(register.id, 'P-2', 'P-1 is spoken for by C-001, P-3 is not the operator’s');
  assert.equal(section.question, 'Should the lamp burn all night? Recommended: no, only till dawn.');
  assert.equal(section.recommend, 'no, only till dawn.');
  assert.equal(section.source, PLAN);
});

test('an answer is written to the call, to the register row it names, shipped and told to the arm', async () => {
  const r = await hall.call('POST', '/api/calls/answer', { id: 'C-001', answer: 'Green' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.shipped, true);
  assert.equal(r.body.woke, true);
  assert.deepEqual(r.body.written, [MASTER, REGISTER]);
  assert.match(text(MASTER), /"C-001",.*"answered","Green"/);
  assert.match(text(MASTER), /\[call:C-001\].*\*\*Green\*\*\n$/);
  assert.match(text(REGISTER), /"P-1",.*"box-a","doing"/);
  assert.match(said(), /home-sync\.sh begin\nhome-sync\.sh ship calls: C-001/);
  assert.match(said(), /rodd-arm\.sh tell --from the Allfather, by a tap on .*C-001/);
  assert.ok(!(await list()).some((c) => c.id === 'C-001'));
});

test('a section item leaves the list once its plan’s CHANGE LOG holds the answer', async () => {
  const item = (await list()).find((c) => c.kind === 'section');
  const r = await hall.call('POST', '/api/calls/answer', { id: item.id, answer: 'Till dawn' });
  assert.equal(r.status, 200, r.text);
  assert.ok(text(PLAN).includes(`[call:${item.id}]`));
  assert.ok(!(await list()).some((c) => c.id === item.id));
});

test('a register row becomes the machine’s work, and a decision goes through its own door', async () => {
  assert.equal((await hall.call('POST', '/api/calls/answer', { id: 'P-2', answer: 'Oil it' })).status, 200);
  assert.match(text(REGISTER), /"P-2",.*"box-a","doing","7"/);
  assert.equal((await hall.call('POST', '/api/calls/answer', { id: 'D-0001', answer: 'Naglfar' })).status, 200);
  assert.match(said(), /decision\.sh answer D-0001 Naglfar --word a tap on /);
});

test('nothing is written for an unknown call, an empty answer, a forged tap or a guest', async () => {
  assert.equal((await hall.call('POST', '/api/calls/answer', { id: 'C-999', answer: 'x' })).status, 404);
  assert.equal((await hall.call('POST', '/api/calls/answer', { id: 'D-0001', answer: '   ' })).status, 400);
  const cookie = ((await fetch(`${hall.url}/api/auth/me`)).headers.get('set-cookie') ?? '').split(';')[0];
  const forged = await fetch(`${hall.url}/api/calls/answer`, { method: 'POST', headers: { cookie, 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(forged.status, 415);
  const db = new Database(path.join(dir, 'hall.db'));
  const t = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users(id,email,name,created_at) VALUES (?,?,?,?)').run('usr_guest', 'guest@example.test', 'x', Date.now());
  db.prepare('INSERT INTO auth_sessions(token,user_id,created_at,expires_at) VALUES (?,?,?,?)').run(t, 'usr_guest', Date.now(), Date.now() + 3600_000);
  db.close();
  const guest = await fetch(`${hall.url}/api/calls`, { headers: { cookie: `grokbot_session=${t}` } });
  assert.equal(guest.status, 403);
});

test('the small writers keep the file whole', () => {
  assert.equal(setRow('x[1]{id,state}:\n  "a","open"\n', 'x', 'b', { state: 'done' }), null);
  assert.equal(addToLog('# t\n', '- one'), '# t\n\n## CHANGE LOG\n\n- one\n');
  assert.equal(addToLog('## CHANGE LOG\n\n- a\n\n## After\n\nz\n', '- b'), '## CHANGE LOG\n\n- a\n- b\n\n## After\n\nz\n');
  assert.equal(sectionItems('## For the Allfather\n\n- one?\n\n---\n\n- two\n').length, 1);
});
