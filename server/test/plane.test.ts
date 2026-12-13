import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { freePort, ground, raise } from './hall-under-test.js';

/** A stand-in plane with invented rooms and threads, answering only with the right token. */
async function standIn(token: string) {
  const port = await freePort();
  const rooms = [
    { id: 'house-room', title: 'A house room', place: null, paused: false, stale: false, consecutive_failures: 0, open_threads: 0, running_threads: 0 },
    { id: 'realm-room', title: 'A realm room', place: 'Realm One', paused: true, pause_reason: 'three_failures', stale: false, consecutive_failures: 3, open_threads: 1, running_threads: 0 },
  ];
  const threads = [
    { id: 'thr_a', title: 'House work', place: null, state: 'running' },
    { id: 'thr_b', title: 'Realm work', place: 'realm-one', state: 'open' },
    { id: 'thr_c', title: 'Elsewhere', place: 'Other', state: 'done' },
  ];
  const needs = [
    { id: 'n1', kind: 'paused_room', room_id: 'realm-room', place: 'Realm One', sentence: 'The room A realm room is paused.' },
    { id: 'n2', kind: 'open_thread', thread_id: 'thr_a', place: null, sentence: 'A house thread is open.' },
  ];
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    const u = new URL(req.url ?? '/', 'http://x');
    if (u.pathname === '/health') return res.end(JSON.stringify({ ok: true, version: 'stand-in' }));
    if (req.headers.authorization !== `Bearer ${token}`) { res.statusCode = 401; return res.end('{}'); }
    if (u.pathname === '/api/v1/rooms') return res.end(JSON.stringify({ rooms }));
    if (u.pathname === '/api/v1/needs') return res.end(JSON.stringify({ needs }));
    if (u.pathname === '/api/v1/threads') {
      const q = (u.searchParams.get('q') ?? '').toLowerCase();
      return res.end(JSON.stringify({ threads: threads.filter((t) => !q || t.title.toLowerCase().includes(q)) }));
    }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', () => r()));
  return { url: `http://127.0.0.1:${port}`, stop: () => new Promise<void>((r) => server.close(() => r())) };
}

function member(dir: string, email: string): string {
  const db = new Database(path.join(dir, 'hall.db'));
  const id = `usr_${crypto.randomBytes(4).toString('hex')}`;
  const t = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO users(id,email,name,created_at) VALUES (?,?,?,?)').run(id, email, 'x', Date.now());
  db.prepare('INSERT INTO auth_sessions(token,user_id,created_at,expires_at) VALUES (?,?,?,?)').run(t, id, Date.now(), Date.now() + 3600_000);
  db.close();
  return `grokbot_session=${t}`;
}

test('with no plane, Rooms and Threads say the plane is not running yet', async () => {
  const hall = await raise();
  try {
    assert.equal((await fetch(`${hall.url}/api/plane/rooms`)).status, 401);
    assert.deepEqual((await hall.call('GET', '/api/plane/status')).body, { state: 'not-set', why: 'the plane is not running yet' });
    const rooms = (await hall.call('GET', '/api/plane/rooms')).body;
    assert.deepEqual(rooms, { state: 'not-set', why: 'the plane is not running yet', rooms: [], needs: [] });
    assert.equal((await hall.call('GET', '/api/plane/threads')).body.state, 'not-set');
  } finally { await hall.stop(); }
});

test('with the plane up, each reader sees the rooms, needs and threads of their places only', async () => {
  const dir = ground();
  const home = path.join(dir, 'ymirhome');
  fs.mkdirSync(path.join(home, 'hodd/identity'), { recursive: true });
  fs.writeFileSync(path.join(home, 'hodd/identity/gimle-access.yaml'), 'people:\n  - email: member@example.test\n    companies: { RealmOne: member }\n');
  fs.writeFileSync(path.join(dir, 'plane.token'), 'invented');
  const plane = await standIn('invented');
  const hall = await raise({ BILSKIRNIR_PLANE_URL: plane.url, BILSKIRNIR_PLANE_TOKEN_FILE: path.join(dir, 'plane.token') }, dir);
  try {
    assert.deepEqual((await hall.call('GET', '/api/plane/status')).body, { state: 'live', version: 'stand-in' });
    const rooms = (await hall.call('GET', '/api/plane/rooms')).body;
    assert.deepEqual([rooms.state, rooms.rooms.map((r: any) => r.id), rooms.needs.map((n: any) => n.id)], ['live', ['house-room', 'realm-room'], ['n1', 'n2']]);
    assert.deepEqual((await hall.call('GET', '/api/plane/threads')).body.threads.map((t: any) => t.id), ['thr_a', 'thr_b', 'thr_c']);
    assert.deepEqual((await hall.call('GET', '/api/plane/threads?q=realm')).body.threads.map((t: any) => t.id), ['thr_b']);

    const cookie = member(dir, 'member@example.test');
    const as = async (p: string) => (await fetch(`${hall.url}${p}`, { headers: { cookie } })).json();
    const mr = await as('/api/plane/rooms');
    assert.deepEqual([mr.rooms.map((r: any) => r.id), mr.needs.map((n: any) => n.id)], [['realm-room'], ['n1']]);
    assert.deepEqual((await as('/api/plane/threads')).threads.map((t: any) => t.id), ['thr_b']);
  } finally { await hall.stop(); }
  await plane.stop();
  // the plane gone: said, never empty
  const after = await raise({ BILSKIRNIR_PLANE_URL: plane.url }, dir);
  try {
    const r = (await after.call('GET', '/api/plane/rooms')).body;
    assert.equal(r.state, 'down');
    assert.match(r.why, /not answering/);
  } finally { await after.stop(); }
});

test('a thread opens to its output and acts; a room opens to its threads and runs, pauses and resumes; each cut by place', async () => {
  const { spawn } = await import('node:child_process');
  const dir = ground();
  const home = path.join(dir, 'ymirhome');
  fs.mkdirSync(path.join(home, 'hodd/identity'), { recursive: true });
  fs.writeFileSync(path.join(home, 'hodd/identity/gimle-access.yaml'), 'people:\n  - email: member@example.test\n    companies: { OtherRealm: member }\n');
  fs.writeFileSync(path.join(dir, 'plane.token'), 'invented');
  const port = await freePort();
  const plane = spawn(process.execPath, [path.resolve(import.meta.dirname, '../../tests/plane-standin.mjs'), String(port), 'invented'], { stdio: 'pipe' });
  await new Promise<void>((r) => plane.stdout!.once('data', () => r()));
  const hall = await raise({ BILSKIRNIR_PLANE_URL: `http://127.0.0.1:${port}`, BILSKIRNIR_PLANE_TOKEN_FILE: path.join(dir, 'plane.token') }, dir);
  try {
    const t = (await hall.call('GET', '/api/plane/threads/thr_open')).body.thread;
    assert.equal(t.state, 'open');
    assert.ok(t.events.some((e: any) => e.type === 'tool.result' && /no lantern list yet/.test(e.data.text)), 'the output travels with the thread');
    assert.deepEqual(t.actions.slice(0, 3), ['retry', 'dismiss', 'archive']);

    const ev = (await hall.call('GET', `/api/plane/threads/thr_open/events?after=${t.events_next - 1}`)).body;
    assert.equal(ev.events.length, 1);

    // a verb the thread does not offer is refused before it reaches the plane; one it offers lands
    assert.equal((await hall.call('POST', '/api/plane/threads/thr_open/stop', {})).status, 409);
    assert.equal((await hall.call('POST', '/api/plane/threads/thr_open/explode', {})).status, 400);
    const retried = (await hall.call('POST', '/api/plane/threads/thr_open/retry', {})).body;
    assert.match(retried.message, /Retrying thread thr_open/);
    assert.equal((await hall.call('GET', '/api/plane/threads/thr_open')).body.thread.state, 'running');

    const sent = (await hall.call('POST', '/api/plane/threads/thr_chat/messages', { text: 'Yes, order them.' })).body;
    assert.match(sent.message, /Sent/);
    assert.equal((await hall.call('POST', '/api/plane/threads/thr_chat/messages', { text: '  ' })).status, 400);

    const room = (await hall.call('GET', '/api/plane/rooms/lantern-check')).body;
    assert.equal(room.room.command, 'lantern-check --all');
    assert.deepEqual(room.threads.map((x: any) => x.id), ['thr_open']);
    assert.match((await hall.call('POST', '/api/plane/rooms/bell-tower/resume', {})).body.message, /back on its schedule/);
    assert.match((await hall.call('POST', '/api/plane/rooms/bell-tower/pause', {})).body.message, /off until you resume/);
    const run = (await hall.call('POST', '/api/plane/rooms/lantern-check/run', {})).body;
    assert.ok(run.thread_id, 'running a room names its new thread');
    assert.equal((await hall.call('POST', '/api/plane/rooms/lantern-check/explode', {})).status, 400);

    // a write must come as JSON
    const cookie = member(dir, 'member@example.test');
    const asForm = await fetch(`${hall.url}/api/plane/threads/thr_elsewhere/archive`, { method: 'POST', headers: { cookie, 'content-type': 'text/plain' }, body: 'x' });
    assert.equal(asForm.status, 415);
    // a member sees and acts on the threads of their own place only
    assert.equal((await fetch(`${hall.url}/api/plane/threads/thr_open`, { headers: { cookie } })).status, 404);
    assert.equal((await fetch(`${hall.url}/api/plane/threads/thr_open/archive`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' })).status, 404);
    assert.equal((await fetch(`${hall.url}/api/plane/rooms/lantern-check/run`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: '{}' })).status, 404);
    const own = await fetch(`${hall.url}/api/plane/threads/thr_elsewhere`, { headers: { cookie } });
    assert.equal(own.status, 200);
  } finally { plane.kill(); await hall.stop(); }
});
