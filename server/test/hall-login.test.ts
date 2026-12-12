import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import Database from 'better-sqlite3';
import { test } from 'node:test';
import { hallIdentity, loopbackSocket } from '../src/lib/hall-login.js';
import { freePort, raise } from './hall-under-test.js';

const THROUGH_THE_HALL = { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-host': 'hall.example.test', 'x-forwarded-proto': 'https' };

test('the hall’s headers are believed only from the loopback proxy, with its forwarding mark', () => {
  const h = (o: Record<string, string>) => (n: string) => o[n];
  const who = { ...THROUGH_THE_HALL, 'remote-email': 'Guest@Example.Test', 'remote-name': 'A Guest' };
  assert.deepEqual(hallIdentity(h(who), '127.0.0.1'), { email: 'guest@example.test', name: 'A Guest' });
  assert.deepEqual(hallIdentity(h(who), '::ffff:127.0.0.1'), { email: 'guest@example.test', name: 'A Guest' });
  // the hall's login comes along with the address, and an address without a dot (LOCAL_OPERATOR's form) is one
  assert.deepEqual(hallIdentity(h({ ...THROUGH_THE_HALL, 'remote-user': 'Keeper', 'remote-email': 'keeper@localhost' }), '127.0.0.1'), { email: 'keeper@localhost', login: 'keeper' });
  assert.equal(hallIdentity(h(who), '192.0.2.7'), null, 'not from the loopback proxy');
  assert.equal(hallIdentity(h({ 'remote-email': 'guest@example.test' }), '127.0.0.1'), null, 'no forwarding mark: the machine itself');
  assert.deepEqual(hallIdentity(h({ ...THROUGH_THE_HALL, 'remote-user': 'guest@example.test' }), '::1'), { email: 'guest@example.test', login: 'guest@example.test' });
  assert.deepEqual(hallIdentity(h({ ...THROUGH_THE_HALL, 'remote-user': 'guest' }), '127.0.0.1'), { login: 'guest' }, 'a login alone is carried, for HALL_OPERATOR to judge');
  assert.equal(hallIdentity(h(THROUGH_THE_HALL), '127.0.0.1'), null, 'the proxy, but nobody named');
  assert.equal(loopbackSocket(undefined), false);
});

test('one login: the person the hall names is signed in, the operator as the operator, and no Google button', async () => {
  const hall = await raise();
  try {
    const me = async (headers: Record<string, string>) => {
      const r = await fetch(`${hall.url}/api/auth/me`, { headers });
      return { body: await r.json() as any, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0] };
    };
    // the operator, through the hall: the same person the machine itself seats
    const seated = (await hall.call('GET', '/api/auth/me')).body.user;
    const op = await me({ ...THROUGH_THE_HALL, 'remote-email': 'operator@example.test', 'remote-user': 'operator' });
    assert.equal(op.body.user.id, seated.id);
    assert.equal(op.body.hall, true);
    assert.equal(op.body.googleLogin, false);
    assert.match(op.cookie, /^grokbot_session=/);
    // the session it set works for the rest of the API
    assert.equal((await fetch(`${hall.url}/api/bots`, { headers: { cookie: op.cookie } })).status, 200);

    // someone else the hall names: their own person, by the name the hall gives
    const guest = await me({ ...THROUGH_THE_HALL, 'remote-email': 'guest@example.test', 'remote-name': 'A Guest' });
    assert.equal(guest.body.user.email, 'guest@example.test');
    assert.equal(guest.body.user.name, 'A Guest');
    assert.notEqual(guest.body.user.id, seated.id);
    // the hall wins over an older session of someone else in the same browser
    const swapped = await me({ ...THROUGH_THE_HALL, cookie: op.cookie, 'remote-email': 'guest@example.test' });
    assert.equal(swapped.body.user.email, 'guest@example.test');

    // straight to the port with the hall's header but no forwarding mark: ignored, never seated as that person
    const forged = await me({ 'remote-email': 'guest@example.test' });
    assert.equal(forged.body.hall, false);
    assert.notEqual(forged.body.user?.email, 'guest@example.test');
    // through a proxy with nobody named: nobody is seated
    const nobody = await me({ ...THROUGH_THE_HALL });
    assert.equal(nobody.body.user, null);
  } finally { await hall.stop(); }
});

test('a hall person this hall does not allow is told why, and the road can be switched off', async () => {
  let hall = await raise({ ALLOWED_EMAILS: 'operator@example.test' });
  try {
    const r = await (await fetch(`${hall.url}/api/auth/me`, { headers: { ...THROUGH_THE_HALL, 'remote-email': 'stranger@example.test' } })).json() as any;
    assert.equal(r.user, null);
    assert.match(r.hallRefused, /not allowed/);
  } finally { await hall.stop(); }
  hall = await raise({ HALL_LOGIN: '0' });
  try {
    const r = await (await fetch(`${hall.url}/api/auth/me`, { headers: { ...THROUGH_THE_HALL, 'remote-email': 'guest@example.test' } })).json() as any;
    assert.deepEqual([r.user, r.hall], [null, false]);
  } finally { await hall.stop(); }
});

/** A stand-in for Composio that refuses every key, as it refused the heart's placeholder. */
async function refusingComposio() {
  const port = await freePort();
  let asked = 0;
  const server = http.createServer((_req, res) => { asked++; res.statusCode = 401; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ error: { message: 'Invalid API key format' } })); });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', () => r()));
  return { url: `http://127.0.0.1:${port}`, asked: () => asked, stop: () => new Promise<void>((r) => server.close(() => r())) };
}

test('/auth/google/start never answers 500: a placeholder key is not asked, a refused key sends the browser back', async () => {
  const composio = await refusingComposio();
  // the heart's case: a five-character placeholder. Composio is never called, and no button is offered.
  let hall = await raise({ COMPOSIO_API_KEY: 'abcde', COMPOSIO_BASE_URL: composio.url });
  try {
    assert.equal((await hall.call('GET', '/api/auth/me')).body.googleLogin, false);
    const r = await fetch(`${hall.url}/api/auth/google/start`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/?login=unavailable');
    assert.equal(composio.asked(), 0);
  } finally { await hall.stop(); }
  // a key that looks right but Composio refuses: one try, back to the page, and the button goes away
  hall = await raise({ COMPOSIO_API_KEY: 'ak_invented_key_for_the_test_only', COMPOSIO_BASE_URL: composio.url });
  try {
    const anon = { 'x-forwarded-for': '203.0.113.9' };  // through a proxy, nobody named: the sign-in page's own view
    assert.equal((await (await fetch(`${hall.url}/api/auth/me`, { headers: anon })).json() as any).googleLogin, true);
    const r = await fetch(`${hall.url}/api/auth/google/start`, { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), '/?login=unavailable');
    assert.ok(composio.asked() >= 1);
    assert.equal((await (await fetch(`${hall.url}/api/auth/me`, { headers: anon })).json() as any).googleLogin, false);
    assert.equal((await fetch(`${hall.url}/api/auth/google/start`, { redirect: 'manual' })).status, 302);
  } finally { await hall.stop(); await composio.stop(); }
});

// The heart's real shapes, invented: LOCAL_OPERATOR is a no-dot local address, the hall hands over its login and a
// mailbox-style address. The mailbox is put together here so this file carries no personal-mailbox shape.
const LOCAL_OP = 'keeper@localhost';
const MAILBOX = ['the.keeper', ['gm', 'ail.com'].join('')].join('@');

test('HALL_OPERATOR: the hall\'s operator is the LOCAL_OPERATOR user, with their agents, never a new user', async () => {
  const hall = await raise({ LOCAL_OPERATOR: LOCAL_OP, HALL_OPERATOR: ' Keeper , someone@example.test' });
  try {
    // the operator as the machine itself seats them, with an agent and a word said
    const seated = (await hall.call('GET', '/api/auth/me')).body.user;
    assert.equal(seated.email, LOCAL_OP);
    const bots = (await hall.call('GET', '/api/bots')).body.bots.map((b: any) => b.id);
    await hall.call('POST', `/api/bots/${bots[0]}/messages`, { text: 'a word before the hall' });

    const me = async (headers: Record<string, string>) => {
      const r = await fetch(`${hall.url}/api/auth/me`, { headers });
      return { body: await r.json() as any, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0] };
    };
    // through the hall: the hall's login and a mailbox address, exactly the shapes the proxy hands over
    const op = await me({ ...THROUGH_THE_HALL, 'remote-user': 'keeper', 'remote-email': MAILBOX, 'remote-name': 'The Keeper' });
    assert.equal(op.body.user.id, seated.id);
    assert.equal(op.body.user.email, LOCAL_OP);
    assert.equal(op.body.hallRefused, null);
    const theirs = (await (await fetch(`${hall.url}/api/bots`, { headers: { cookie: op.cookie } })).json() as any).bots.map((b: any) => b.id);
    assert.deepEqual(theirs, bots, 'the same agents');
    const words = await (await fetch(`${hall.url}/api/conversations/${bots[0]}`, { headers: { cookie: op.cookie } })).json() as any;
    assert.equal(words.conversations[0].opening, 'a word before the hall');

    // an address in HALL_OPERATOR, any case, with another login: still the operator
    assert.equal((await me({ ...THROUGH_THE_HALL, 'remote-user': 'other-login', 'remote-email': 'Someone@Example.Test' })).body.user.id, seated.id);
    // LOCAL_OPERATOR's own no-dot address handed over: the operator
    assert.equal((await me({ ...THROUGH_THE_HALL, 'remote-email': LOCAL_OP })).body.user.id, seated.id);
    // already signed in as the operator: kept, no new session
    assert.equal((await me({ ...THROUGH_THE_HALL, cookie: op.cookie, 'remote-user': 'keeper', 'remote-email': MAILBOX })).cookie, '');

    // someone the list does not name is their own person, never the operator
    const guest = await me({ ...THROUGH_THE_HALL, 'remote-user': 'guest', 'remote-email': 'guest@example.test' });
    assert.notEqual(guest.body.user.id, seated.id);
    assert.equal(guest.body.user.email, 'guest@example.test');
    // a login alone that is not the operator: told why, nobody seated
    const bare = await me({ ...THROUGH_THE_HALL, 'remote-user': 'guest' });
    assert.equal(bare.body.user, null);
    assert.match(bare.body.hallRefused, /no address/);

    // no user was ever made for the operator's mailbox
    const db = new Database(path.join(hall.dir, 'hall.db'));
    assert.equal((db.prepare('SELECT COUNT(*) n FROM users WHERE lower(email)=?').get(MAILBOX) as any).n, 0);
    db.close();
  } finally { await hall.stop(); }
});

test('HALL_OPERATOR with no LOCAL_OPERATOR says so, and never makes a stand-in operator', async () => {
  const hall = await raise({ LOCAL_OPERATOR: '', HALL_OPERATOR: 'keeper' });
  try {
    const r = await (await fetch(`${hall.url}/api/auth/me`, { headers: { ...THROUGH_THE_HALL, 'remote-user': 'keeper', 'remote-email': MAILBOX } })).json() as any;
    assert.equal(r.user, null);
    assert.match(r.hallRefused, /LOCAL_OPERATOR is not set/);
  } finally { await hall.stop(); }
});
