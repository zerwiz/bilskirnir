/**
 * The Fleet board's write door, POST /api/fleet-board/tell: who may tap it, what it refuses before anything is passed
 * on, and what it says while the runtime has no door. The runtime is a fenced temp folder: nothing is ever sent.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { ground, raise, stubDoor, type Hall } from './hall-under-test.js';

function operatorHome(): string {
  const dir = ground();
  const file = path.join(dir, 'ymirhome', 'hodd', 'identity', 'operator.yaml');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'name: The keeper\nemail: operator@example.test\n');
  return dir;
}

/** A second signed-in person who is not the operator. */
function guest(dir: string): string {
  const db = new Database(path.join(dir, 'hall.db'));
  const id = `usr_${crypto.randomBytes(4).toString('hex')}`;
  const t = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users(id,email,name,created_at) VALUES (?,?,?,?)').run(id, 'guest@example.test', 'x', Date.now());
  db.prepare('INSERT INTO auth_sessions(token,user_id,created_at,expires_at) VALUES (?,?,?,?)').run(t, id, Date.now(), Date.now() + 3600_000);
  db.close();
  return `grokbot_session=${t}`;
}

/** The operator's own session, for requests whose headers the test writes itself. */
async function cookieOf(hall: Hall): Promise<string> {
  return ((await fetch(`${hall.url}/api/auth/me`)).headers.get('set-cookie') ?? '').split(';')[0];
}

async function post(hall: Hall, cookie: string, headers: Record<string, string>, body: unknown) {
  const r = await fetch(`${hall.url}/api/fleet-board/tell`, { method: 'POST', headers: { cookie, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
}

const ORDER = { verb: 'stop', dryRun: false };
const JSON_TYPE = { 'content-type': 'application/json' };

test('a runtime with no fleet door says so, and only the operator reaches the write door at all', async () => {
  const dir = operatorHome();
  const hall = await raise({}, dir);
  try {
    const cookie = await cookieOf(hall);
    assert.equal((await post(hall, '', JSON_TYPE, ORDER)).status, 401);
    const other = await post(hall, guest(dir), JSON_TYPE, ORDER);
    assert.equal(other.status, 403);
    assert.match(other.body.error, /Only the operator/);

    const read = await hall.call('GET', '/api/fleet-board');
    assert.equal(read.status, 503);
    assert.match(read.body.error, /room\.sh.*not in this machine.s Ymir runtime yet/);
    const tell = await post(hall, cookie, JSON_TYPE, ORDER);
    assert.equal(tell.status, 502);
    assert.match(tell.body.error, /tell-all\.sh.*not in this machine.s Ymir runtime yet/);
  } finally { await hall.stop(); }
});

test('a forged or malformed order is refused before the door runs', async () => {
  const dir = operatorHome();
  // a stand-in door that only writes down that it ran, and with what
  const ran = path.join(dir, 'door-ran');
  stubDoor(dir, 'bin/fleet/tell-all.sh', `printf '%s\\n' "$@" >>"${ran}"\necho '{"verb":"stop","targets":[]}'`);
  const hall = await raise({ BILSKIRNIR_PUBLIC_URL: 'https://hall.example.test' }, dir);
  try {
    const cookie = await cookieOf(hall);

    // a body a browser would send across origins without a preflight
    for (const type of ['text/plain', 'text/plain;charset=UTF-8', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'text/plain; application/json', 'application/jsonx']) {
      assert.equal((await post(hall, cookie, { 'content-type': type }, ORDER)).status, 415, type);
    }
    assert.equal((await post(hall, cookie, {}, ORDER)).status, 415, 'fetch names a bare string text/plain');
    // another page's order, even as JSON: another loopback port is the "same site" to the cookie
    for (const origin of ['http://127.0.0.1:1', 'http://localhost:5173', 'https://other.example.test', 'null']) {
      assert.equal((await post(hall, cookie, { ...JSON_TYPE, origin }, ORDER)).status, 403, origin);
    }
    for (const [bad, order] of Object.entries({
      'an unknown verb': { verb: 'reboot' },
      'an unsafe machine name': { verb: 'stop', machine: 'a;b' },
      'a line beginning with a dash': { verb: 'say', text: '--from x' },
      'an empty say': { verb: 'say', text: '   ' },
      'a line over 2000 characters': { verb: 'say', text: 'x'.repeat(2001) },
    })) assert.equal((await post(hall, cookie, JSON_TYPE, order)).status, 400, bad);
    assert.equal((await post(hall, cookie, JSON_TYPE, 'not json')).status, 400);
    assert.equal(fs.existsSync(ran), false, 'no refused order reached the door');

    // the hall's own page (and its public address) still gets through, stamped as the operator's tap
    for (const headers of [JSON_TYPE, { 'content-type': 'application/json; charset=utf-8', origin: hall.url }, { ...JSON_TYPE, origin: 'https://hall.example.test' }]) {
      assert.equal((await post(hall, cookie, headers, { verb: 'report', dryRun: true })).status, 200, JSON.stringify(headers));
    }
    const args = fs.readFileSync(ran, 'utf8');
    assert.equal(args.match(/--dry-run/g)?.length, 3);
    assert.match(args, /^the Allfather, by a tap on Bilskirnir.s Fleet board$/m);
  } finally { await hall.stop(); }
});
