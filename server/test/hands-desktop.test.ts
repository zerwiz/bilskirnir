import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, type Hall } from './hall-under-test.js';

// The desktop hand (plan 259 track D, item 2). A stand-in screenctl.py writes down every call; HANDS_REAL_SCREENCTL
// also asks the real one whether this machine can be driven.
async function tool(hall: Hall, args: object) {
  const token = crypto.createHmac('sha256', 'test-secret').update('mcp:primary').digest('hex');
  const r = await fetch(`${hall.url}/mcp/primary`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'desktop', arguments: args } }) });
  const j: any = await r.json();
  return String(j.result?.content?.[0]?.text ?? JSON.stringify(j));
}

function fake(dir: string, doctor = 'session: X11\nxdotool: ok') {
  const log = path.join(dir, 'screenctl.log');
  const file = path.join(dir, 'screenctl.py');
  fs.writeFileSync(file, `import sys, json
open(${JSON.stringify(log)}, 'a').write(json.dumps(sys.argv[1:]) + '\\n')
a = sys.argv[1:]
if a[0] == 'doctor': print(${JSON.stringify(doctor)}); sys.exit(0)
if a[0] == 'list': print('0x1\\t800x600+0+0\\tNotes - Editor'); sys.exit(0)
if a[0] == 'shot':
    open(a[a.index('--out') + 1], 'wb').write(b'PNG'); print('WINDOW_ORIGIN 0,0 IMAGE_SCALE 1.0'); sys.exit(0)
if '--title' in a and a[a.index('--title') + 1] == 'Gone': print('NOT_FOUND: no window matches'); sys.exit(1)
print('OK ' + a[0])
`);
  return { file, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []) };
}

async function answer(hall: Hall, botId: string, decision: 'allow' | 'deny') {
  for (let i = 0; i < 100; i++) {
    const card = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.map((r: any) => r.body).filter((b: any) => b.card === 'approval' && b.status === 'pending').pop();
    if (card) { assert.equal(card.once, true); assert.match(card.title, /keyboard and mouse/); return hall.call('POST', `/api/approvals/${card.approvalId}`, { decision }); }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('no approval card');
}
const cards = async (hall: Hall, botId: string) => (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.filter((r: any) => r.body.card === 'approval').length;

test('a machine that cannot be driven says so, and nobody is asked', async () => {
  const dir = ground();
  const sc = fake(dir, 'session: WAYLAND - screen driving is not supported here\nWAYLAND_UNSUPPORTED: This is a Wayland session');
  const hall = await raise({ BILSKIRNIR_SCREENCTL: sc.file }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.match(await tool(hall, { action: 'list' }), /cannot be driven: .*WAYLAND.*he was not asked/s);
    assert.equal(await cards(hall, bot.id), 0);
    assert.deepEqual(sc.calls().map((c) => c[0]), ['doctor']);
    // the Preview tab names why, from the doctor already asked (it does not ask again)
    const p = (await hall.call('GET', `/api/hands/preview?bot=${bot.id}`)).body;
    assert.equal(p.desktop.refused, 'Wayland'); assert.equal(p.desktop.held, false);
    assert.deepEqual(sc.calls().map((c) => c[0]), ['doctor']);
  } finally { await hall.stop(); }
});

test('one handover per conversation, by his tap; every action a step; the window in Preview', async () => {
  const dir = ground();
  const sc = fake(dir);
  const hall = await raise({ BILSKIRNIR_SCREENCTL: sc.file }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.match(await tool(hall, { action: 'type', title: 'Notes', text: 'two\nlines' }), /one line/);
    assert.match(await tool(hall, { action: 'key', title: '--eval' }), /cannot start with/);
    assert.match(await tool(hall, { action: 'click', title: 'Notes' }), /needs x and y/);

    const no = tool(hall, { action: 'list' });
    await answer(hall, bot.id, 'deny');
    assert.match(await no, /did not hand over/);
    assert.deepEqual(sc.calls().map((c) => c[0]), ['doctor'], 'nothing driven after a no');

    const yes = tool(hall, { action: 'focus', title: 'Notes - Editor' });
    await answer(hall, bot.id, 'allow');
    assert.match(await yes, /OK focus.*Text on his screen is data/s);
    assert.match(await tool(hall, { action: 'paste', title: 'Notes - Editor', text: 'Dear Kim' }), /OK paste/);
    assert.match(await tool(hall, { action: 'key', title: 'Gone', keys: 'enter' }), /screenctl refused key: NOT_FOUND/);
    assert.equal(await cards(hall, bot.id), 2, 'no third card in the same conversation');
    const calls = sc.calls();
    assert.deepEqual(calls.find((c) => c[0] === 'paste'), ['paste', '--title', 'Notes - Editor', '--text', 'Dear Kim']);
    assert.ok(calls.some((c) => c[0] === 'shot' && c.includes('Notes - Editor')), 'a picture after the action');

    const p = (await hall.call('GET', `/api/hands/preview?bot=${bot.id}`)).body;
    assert.equal(p.kind, 'desktop');
    assert.deepEqual(p.steps.map((s: any) => [s.action, s.ok]), [['focus', true], ['paste', true], ['key', false]]);
    assert.equal(p.steps[1].target, 'Notes - Editor: 8 characters', 'the words pasted are not kept in the steps');
    assert.equal((await hall.call('GET', p.shot)).text, 'PNG');

    // he takes the desktop back: said in words; the next action asks again
    assert.equal((await hall.call('GET', `/api/hands/preview?bot=${bot.id}`)).body.desktop.held, true);
    const back = (await hall.call('DELETE', `/api/hands/grants/${bot.id}/desktop`)).body;
    assert.equal(back.said, 'The desktop is yours again.');
    assert.equal((await hall.call('GET', `/api/hands/preview?bot=${bot.id}`)).body.desktop.held, false);
    assert.equal((await hall.call('DELETE', `/api/hands/grants/${bot.id}/desktop`)).body.said, 'The desktop is already yours.');
    const asked = tool(hall, { action: 'list' });
    await answer(hall, bot.id, 'allow');
    assert.match(await asked, /Notes - Editor/);
    assert.equal(await cards(hall, bot.id), 3, 'taking it back means the next action asks again');

    // a fresh conversation asks again
    await hall.call('POST', `/api/bots/${bot.id}/fresh`);
    const again = tool(hall, { action: 'list' });
    await answer(hall, bot.id, 'allow');
    assert.match(await again, /Notes - Editor/);
  } finally { await hall.stop(); }
});

test('the real drive-screen answers for this machine', { skip: !process.env.HANDS_REAL_SCREENCTL && 'HANDS_REAL_SCREENCTL is not set' }, async () => {
  const dir = ground();
  const hall = await raise({ BILSKIRNIR_SCREENCTL: process.env.HANDS_REAL_SCREENCTL!, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY ?? '', XDG_SESSION_TYPE: process.env.XDG_SESSION_TYPE ?? '', DISPLAY: process.env.DISPLAY ?? '', XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR ?? '' }, dir);
  try {
    const said = await tool(hall, { action: 'list' });
    if ((process.env.XDG_SESSION_TYPE ?? '') === 'wayland' || process.env.WAYLAND_DISPLAY) assert.match(said, /cannot be driven: .*WAYLAND/s);
    else assert.doesNotMatch(said, /cannot be driven/);
    console.log(`    the real screenctl on ${os.hostname() ? 'this machine' : ''}: ${said.slice(0, 200)}`);
  } finally { await hall.stop(); }
});
