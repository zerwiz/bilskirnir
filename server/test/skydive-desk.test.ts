import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { holdControl, controlHeld } from '../src/control.js';

// the server's settings are read when it is imported; this file uses only the desk's half of it
process.env.SESSION_SECRET ??= 'test-secret';
process.env.DATA_DIR ??= fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), 'skydive-data-'));
const { FILE_WALL, __seatForTest, createDeskPlatform, loadSkydiveConfig, parseWindows, q, skydiveAnswer, skydiveHeard, skydiveState, skydiveTool, SKYDIVE_TOOL_NAMES } = await import('../src/skydive-desk.js');

// Vár's computer use: Rödd's core, byte for byte, on the desk's screens. The desk's shell is faked here.
const LIST = `0x01000003  0 chromium.Chromium  desk  Search - Chromium
0x01200004  0 xfce4-terminal.Xfce4-terminal  desk  Terminal
0x0100000a -1 desk  Desktop`;

function desk(over: { held?: () => boolean; list?: string } = {}) {
  const ran: string[] = [];
  const marks: unknown[][] = [];
  const tabs: string[] = [];
  const platform = createDeskPlatform({
    bash: async (command) => {
      ran.push(command);
      if (command.startsWith('wmctrl -lx')) return { success: true, output: `${over.list ?? LIST}\n---\n${0x01000003}`, exit_code: 0 };
      if (command.startsWith('xdotool getdisplaygeometry')) return { success: true, output: '1280 800\nQUJD', exit_code: 0 };
      return { success: true, output: '', exit_code: 0 };
    },
    emit: (ev) => { if ('marks' in ev) marks.push(ev.marks as unknown[]); },
    held: over.held ?? (() => false),
    openTab: async (url) => { tabs.push(url); return true; },
  });
  return { platform, ran, marks, tabs };
}

function model(replies: object[]) {
  const asked: any[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (b) => { body += b; });
    req.on('end', () => {
      asked.push(JSON.parse(body));
      const next = replies.shift() ?? { answer: 'Done.', done: true };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(next) } }] }));
    });
  });
  return new Promise<{ roads: any[]; asked: any[]; close: () => void }>((resolve) => server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number };
    resolve({ roads: [{ name: 't', baseUrl: `http://127.0.0.1:${port}/v1`, model: 'm', key: '' }], asked, close: () => server.close() });
  }));
}

const moves = (d: { ran: string[] }) => d.ran.filter((c) => c.startsWith('xdotool mousemove')).length;

test("the core here is Rödd's, byte for byte (no second copy)", () => {
  const out = execFileSync('bash', [new URL('../../scripts/skydive-core-sync.sh', import.meta.url).pathname, '--check'], { encoding: 'utf8' });
  assert.match(out, /the same as Rödd's/);
});

test("the voice is given Rödd's screen tools, by the same names", () => {
  assert.deepEqual(SKYDIVE_TOOL_NAMES, ['skydive_mode', 'screen_look', 'screen_point', 'screen_do', 'screen_confirm', 'screen_stop']);
});

test('windows are read from wmctrl, and the focused one is found by its id', async () => {
  assert.deepEqual(parseWindows(LIST).map((w) => [w.app, w.title]), [['chromium', 'Search - Chromium'], ['xfce4-terminal', 'Terminal']]);
  const { platform } = desk();
  const ctx = await platform.context();
  assert.deepEqual(ctx.active, { app: 'chromium', title: 'Search - Chromium' });
  assert.equal(ctx.windows.length, 2);
  assert.equal(ctx.passwordFocused, null);
});

test("a picture is one scaled jpeg held in memory, with the desk's real size beside it", async () => {
  const { platform } = desk();
  const f = await platform.capture();
  assert.equal(f.mime, 'image/jpeg');
  assert.equal(f.data, 'QUJD');
  assert.deepEqual(f.screen, { width: 1280, height: 800 });
});

test('the hands: click, double click, type, key, scroll, launch, focus, url and open', async () => {
  const d = desk();
  const frame = { screen: { width: 1001, height: 501 } };
  await d.platform.perform({ do: 'click', x: 500, y: 500, button: 'left', double: false }, frame);
  await d.platform.perform({ do: 'click', x: 0, y: 1000, button: 'right', double: true }, frame);
  await d.platform.perform({ do: 'type', text: "it's here; $(rm -rf /)" }, frame);
  await d.platform.perform({ do: 'key', keys: 'ctrl+l' }, frame);
  await d.platform.perform({ do: 'scroll', x: 500, y: 500, dy: -3 }, frame);
  await d.platform.perform({ do: 'launch', app: 'Browser' }, frame);
  await d.platform.perform({ do: 'focus', title: "Bob's page" }, frame);
  await d.platform.perform({ do: 'url', url: 'https://example.org/a b' }, frame);
  await d.platform.perform({ do: 'open', path: '/root/Downloads/a.pdf' }, frame);
  assert.deepEqual(d.ran, [
    'xdotool mousemove 500 250 click 1',
    'xdotool mousemove 0 500 click --repeat 2 --delay 90 3',
    `xdotool type --delay 25 -- 'it'\\''s here; $(rm -rf /)'`,
    `xdotool key -- 'ctrl+l'`,
    'xdotool mousemove 500 250 click --repeat 3 --delay 40 4',
    `command -v 'chromium' >/dev/null || { echo "chromium is not installed on this computer"; exit 1; }; (nohup 'chromium' >/dev/null 2>&1 &)`,
    `wmctrl -a 'Bob'\\''s page'`,
  ]);
  assert.deepEqual(d.tabs, ['https://example.org/a b', 'file:///root/Downloads/a.pdf']);
});

test('the hands refuse a profile, a key file and an app name that is a command', async () => {
  const d = desk();
  for (const bad of ['/root/.config/chromium/Default/Cookies', '/root/.ssh/id_ed25519', '/data/desk/vnc.pass', '/etc/shadow', '/app/.env']) {
    assert.ok(FILE_WALL.test(bad), bad);
    await assert.rejects(d.platform.perform({ do: 'open', path: bad }, null), /not one I open/);
  }
  await assert.rejects(d.platform.perform({ do: 'launch', app: 'x; rm -rf /' }, null), /cannot start/);
  assert.equal(d.tabs.length, 0);
});

test('while he holds the screen the hands stand still and the pointer counts as taken', async () => {
  const free = holdControl('b-held');
  const d = desk({ held: () => controlHeld('b-held') });
  assert.equal(await d.platform.userMoved(), true);
  await assert.rejects(d.platform.perform({ do: 'type', text: 'x' }, null), /keep my hands off/);
  assert.throws(() => d.platform.startAct(), /keep my hands off/);
  free();
  assert.equal(await d.platform.userMoved(), false);
  await d.platform.perform({ do: 'key', keys: 'Return' }, null);
});

test('the roads are read from the config file, the key from where it is named', () => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), 'skyconf-'));
  fs.mkdirSync(path.join(dir, 'bilskirnir'));
  fs.writeFileSync(path.join(dir, 'bilskirnir', 'skydive.json'), JSON.stringify({ roads: [{ name: 'a', baseUrl: 'http://x/v1', model: 'm', keyFrom: 'env:K1' }], deny: ['acme'] }));
  const c = loadSkydiveConfig({ XDG_CONFIG_HOME: dir, HOME: dir, K1: 'secret-from-env' } as any);
  assert.equal(c.roads[0].key, 'secret-from-env');
  assert.deepEqual(c.deny, ['acme']);
  assert.deepEqual(loadSkydiveConfig({ XDG_CONFIG_HOME: `${dir}/none`, HOME: `${dir}/none` } as any).roads, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('look: a sign-in window is never photographed; a calm one is, and the answer comes back', async () => {
  const m = await model([{ answer: 'A search page.', marks: [] }]);
  try {
    const bad = desk({ list: '0x01000003  0 chromium.Chromium  desk  Sign in to your account' });
    __seatForTest('b-wall', 'u', bad.platform, m.roads);
    const refused = await skydiveTool('u', 'b-wall', 'screen_look', { question: 'what is this?' });
    assert.match(refused.output, /sign-in page/);
    assert.equal(m.asked.length, 0, 'nothing left for the model');
    assert.ok(!bad.ran.some((c) => c.includes('import -window')), 'no picture was taken');

    const good = desk();
    __seatForTest('b-look', 'u', good.platform, m.roads);
    const ok = await skydiveTool('u', 'b-look', 'screen_look', { question: 'what is this?' });
    assert.equal(ok.output, 'A search page.');
    assert.equal(m.asked.length, 1);
    assert.ok(skydiveState('b-look').on, 'her own computer: the mode opens with the first look');
  } finally { m.close(); }
});

test('do it: a plain step runs; a step that sends waits for his own yes, and one yes covers one step', async () => {
  const m = await model([
    { answer: 'Opening the page.', done: false, action: { do: 'url', url: 'https://example.org/', label: 'open the page', risk: '' } },
    { answer: 'Done.', done: true },
    { answer: 'Sending it.', done: false, action: { do: 'click', x: 900, y: 900, label: 'Send the message', risk: 'send' } },
    { answer: 'Sending it.', done: false, action: { do: 'click', x: 900, y: 900, label: 'Send the message', risk: 'send' } },
    { answer: 'Done.', done: true },
  ]);
  try {
    const d = desk();
    __seatForTest('b-do', 'u', d.platform, m.roads);
    const first = await skydiveTool('u', 'b-do', 'screen_do', { goal: 'open example' });
    assert.equal(first.output, 'Done.');
    assert.deepEqual(d.tabs, ['https://example.org/']);

    const ask = await skydiveTool('u', 'b-do', 'screen_do', { goal: 'send my reply' });
    assert.equal(ask.ask, 'send');
    assert.match(ask.output, /Shall I\?/);
    assert.equal(skydiveState('b-do').asking, true);
    assert.equal(moves(d), 0, 'nothing was clicked yet');

    // the model cannot say yes for him
    assert.match((await skydiveTool('u', 'b-do', 'screen_confirm', {})).output, /not heard you agree/);
    // her own question, caught by the microphone, is not a yes either
    await skydiveHeard('b-do', 'Shall I send it?');
    assert.match((await skydiveTool('u', 'b-do', 'screen_confirm', {})).output, /not heard you agree/);

    // one yes covers one step: the step is taken, and the next one that sends asks again
    await skydiveHeard('b-do', 'yes');
    const next = await skydiveTool('u', 'b-do', 'screen_confirm', {});
    assert.equal(moves(d), 1);
    assert.equal(skydiveState('b-do').asking, true);
    assert.match(next.output, /Shall I\?/);
    assert.equal((await skydiveTool('u', 'b-do', 'screen_confirm', {})).output.includes('not heard you agree'), true, 'the first yes is spent');

    // his click on No ends it; his click on Yes does the step and the errand is done
    assert.equal((await skydiveAnswer('b-do', false)).output, 'Declined.');
    assert.equal(skydiveState('b-do').asking, false);
  } finally { m.close(); }
});

test('his click on Yes, do it is the other yes', async () => {
  const m = await model([
    { answer: 'Deleting.', done: false, action: { do: 'key', keys: 'Delete', label: 'Delete the file', risk: 'delete' } },
    { answer: 'Done.', done: true },
  ]);
  try {
    const d = desk();
    __seatForTest('b-click', 'u', d.platform, m.roads);
    assert.equal((await skydiveTool('u', 'b-click', 'screen_do', { goal: 'delete it' })).ask, 'delete');
    assert.equal((await skydiveAnswer('b-click', true)).output, 'Done.');
    assert.ok(d.ran.includes(`xdotool key -- 'Delete'`));
  } finally { m.close(); }
});

test('a sign-in step is never taken, and stop clears the drawing at once', async () => {
  const m = await model([{ answer: 'Typing it.', done: false, action: { do: 'type', text: 'hunter2', label: 'type the password', risk: 'signin' } }]);
  try {
    const d = desk();
    __seatForTest('b-sign', 'u', d.platform, m.roads);
    assert.match((await skydiveTool('u', 'b-sign', 'screen_do', { goal: 'log in' })).output, /yours to do/);
    assert.ok(!d.ran.some((c) => c.startsWith('xdotool type')));
    assert.equal((await skydiveTool('u', 'b-sign', 'screen_stop', {})).output, 'Stopped; the screen is clear.');
    assert.deepEqual(d.marks.at(-1), []);
  } finally { m.close(); }
});

test('when he holds the screen a step does not run; nothing is clicked under his hand', async () => {
  const m = await model([{ answer: 'Clicking.', done: false, action: { do: 'click', x: 100, y: 100, label: 'a button', risk: '' } }]);
  try {
    const d = desk({ held: () => true });
    __seatForTest('b-take', 'u', d.platform, m.roads);
    const r = await skydiveTool('u', 'b-take', 'screen_do', { goal: 'click it' });
    assert.ok(!r.output.includes('Done'), r.output);
    assert.equal(moves(d), 0);
  } finally { m.close(); }
});

test('quoting', () => { assert.equal(q("a'b"), `'a'\\''b'`); });
