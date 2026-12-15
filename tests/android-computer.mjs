// android-computer.mjs — the computer view in the Android app, on the headless emulator (runbook android-apks.md,
// "The test environment is the gate"): the same proof as tests/computer-screens.mjs, but through the app's own WebView,
// with the phone's own keyboard (adb) and real touches (DevTools input), and a logcat that must stay clean.
//
//   SIGNIN_LINK=<a one-time sign-in link for the app's hall> node tests/android-computer.mjs <hall url the app opens> <out dir> <agent> <her browser's cdp port> <test page url>
//
// The app is a debug build (its WebView answers DevTools); the test page has input#q, a#lnk, #val, #ent.
import { WebSocket } from 'ws';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [hall, out, agent, cdpPort, pageUrl] = process.argv.slice(2);
const link = process.env.SIGNIN_LINK;
if (!pageUrl || !link) { console.error('usage: SIGNIN_LINK=… android-computer.mjs <hall> <out> <agent> <cdp port> <page url>'); process.exit(2); }
mkdirSync(out, { recursive: true });
const ADB = process.env.ADB ?? 'adb';
const PKG = 'org.zerwiz.bilskirnir';
const adb = (...a) => execFileSync(ADB, a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fails = [];
const ok = (cond, what) => { if (!cond) fails.push(what); console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); };

// ---- the app's WebView, through its DevTools socket ----
adb('logcat', '-c');
adb('shell', 'am', 'force-stop', PKG);
adb('shell', 'am', 'start', '-n', `${PKG}/.MainActivity`);
await sleep(3000);
// the WebView's DevTools socket exists only once the window has made its WebView: ask until it answers
const devtools = async () => {
  for (let i = 0; i < 30; i++) {
    try {
      const pid = adb('shell', 'pidof', PKG);
      adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
      const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
      if (list.find((p) => p.type === 'page')) return list;
    } catch { /* not yet */ }
    await sleep(1000);
  }
  throw new Error('the app\'s WebView did not answer DevTools');
};
await devtools();
let ws;
let seq = 0;
const waiting = new Map();
// the app's page; asked again after a navigation, which may hand the window a new DevTools socket
const connect = async () => {
  try { ws?.close(); } catch { /* gone */ }
  const target = (await devtools()).find((p) => p.type === 'page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
};
await connect();
const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; waiting.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (waiting.delete(id)) resolve({ result: { result: {} } }); }, 30000); });
const js = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
const touch = async (x, y, ms = 60) => {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await sleep(ms);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};
const centre = async (sel) => JSON.parse(await js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'null'; const r = e.getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));
const tap = async (sel) => { const c = await centre(sel); if (!c) throw new Error(`no ${sel}`); await touch(c.x, c.y); };
const tapText = async (text, within = 'button') => {
  const c = JSON.parse(await js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(within)})].filter((b) => (b.getAttribute('aria-label') || b.innerText || '').trim().match(new RegExp(${JSON.stringify(text.source)}))).pop(); if (!e) return 'null'; const r = e.getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));
  if (!c) throw new Error(`no button ${text}`);
  await touch(c.x, c.y);
};
const shot = (n) => writeFileSync(`${out}/${n}.png`, execFileSync(ADB, ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }));

// her browser, for the checks only
const pages = async () => (await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json()).filter((p) => p.type === 'page');
const mine = async () => (await pages()).find((p) => p.url.startsWith(pageUrl.replace(/\/$/, '')) && !/page2/.test(p.url));
const cdp = async (expr) => {
  const p = await mine();
  if (!p) return null;
  return new Promise((resolve) => {
    const w = new WebSocket(p.webSocketDebuggerUrl);
    w.on('open', () => w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } })));
    w.on('message', (d) => { const m = JSON.parse(String(d)); if (m.id === 1) { w.close(); resolve(m.result?.result?.value); } });
    w.on('error', () => resolve(null));
  });
};
for (const p of await pages()) if (p.url.startsWith(pageUrl.replace(/\/$/, ''))) await fetch(`http://127.0.0.1:${cdpPort}/json/close/${p.id}`);
await fetch(`http://127.0.0.1:${cdpPort}/json/new?${pageUrl}`, { method: 'PUT' });

// ---- sign in the way a phone does (a one-time link), then open her computer ----
await send('Page.enable');
await send('Page.navigate', { url: link });
await sleep(3500);
await connect();
ok((await js('location.origin')) === new URL(hall).origin, 'the app opened the hall and signed in');
// choose her room the way the app remembers one, then look at it
const botId = await js(`fetch('/api/bots').then((r) => r.json()).then((j) => j.bots.find((b) => b.name === ${JSON.stringify(agent)}).id)`);
await js(`localStorage.setItem('grokbot.selectedBot', ${JSON.stringify(botId)})`);
await send('Page.reload');
await sleep(3500);
await connect();
await js(`new Promise((r) => { const t = setInterval(() => { if (document.querySelector('.chat__pill')) { clearInterval(t); r(true); } }, 300); setTimeout(() => r(false), 15000); })`);
await tap('.chat__pill');
await sleep(400);
await tapText(/Open computer/, '[role=menuitem], button, li, div');
await js(`new Promise((r) => { const t = setInterval(() => { if (document.querySelector('.screen.is-live')) { clearInterval(t); r(true); } }, 300); setTimeout(() => r(false), 25000); })`);
await sleep(1500);
shot('a2-watch');
const v = JSON.parse(await js(`JSON.stringify({ fixed: getComputedStyle(document.querySelector('.viewer')).position, w: document.querySelector('.viewer').getBoundingClientRect().width, iw: innerWidth, ih: innerHeight, h: document.querySelector('.viewer').getBoundingClientRect().height })`));
ok(v.fixed === 'fixed' && Math.abs(v.w - v.iw) < 1.5 && Math.abs(v.h - v.ih) < 1.5, 'in the app the view is a full page, not a card');

// ---- full screen, then Take control ----
await tapText(/^Full screen$/);
await sleep(800);
ok(await js(`getComputedStyle(document.querySelector('.viewer__top')).display === 'none'`), 'full screen: no header');
shot('a3-full');
await tapText(/^Take control$/);
await js(`new Promise((r) => { const t = setInterval(() => { if (document.querySelector('.screen.is-driving.is-live')) { clearInterval(t); r(true); } }, 300); setTimeout(() => r(false), 25000); })`);
await sleep(1500);
const t = await mine();
ok(!!t, 'her browser has the test page');
await fetch(`http://127.0.0.1:${cdpPort}/json/activate/${t.id}`);
await sleep(1500);

const phoneOf = async (selector) => {
  const e = JSON.parse(await cdp(`(() => { const e = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify({ x: e.left + e.width / 2, y: e.top + e.height / 2, sx: window.screenX, sy: window.screenY + (window.outerHeight - window.innerHeight), sw: screen.width, sh: screen.height }); })()`));
  const b = JSON.parse(await js(`(() => { const b = document.querySelector('.screen__view').getBoundingClientRect(); return JSON.stringify({ l: b.left, t: b.top, w: b.width, h: b.height }); })()`));
  return { x: b.l + ((e.sx + e.x) / e.sw) * b.w, y: b.t + ((e.sy + e.y) / e.sh) * b.h };
};
const imeShown = () => /mInputShown=true/.test(adb('shell', 'dumpsys', 'input_method'));

// ---- a tap on a text field raises the phone's own keyboard ----
const input = await phoneOf('#q');
await touch(input.x, input.y);
await sleep(2200);
ok(await cdp('document.activeElement && document.activeElement.id') === 'q', 'a touch reaches the remote text field');
ok(await js(`document.activeElement && document.activeElement.classList.contains('screen__capture')`), 'the tap put the keyboard field in focus');
ok(imeShown(), "the phone's soft keyboard is up");
shot('a4-keyboard');

// ---- the phone's own keys: a word, Backspace, Enter ----
adb('shell', 'input', 'text', 'hello');
await sleep(900);
ok(await cdp('document.getElementById("q").value') === 'hello', 'the word typed on the phone appears in the remote field');
adb('shell', 'input', 'keyevent', 'KEYCODE_DEL');
await sleep(600);
ok(await cdp('document.getElementById("q").value') === 'hell', 'Backspace deletes a letter in the remote field');
adb('shell', 'input', 'keyevent', 'KEYCODE_ENTER');
await sleep(600);
ok(await cdp('document.getElementById("ent").textContent') === 'enter: 1', 'Enter reaches the remote field');
shot('a5-typed');

// ---- a link, then hand back ----
// the keyboard is still up, as it is for a person who has just typed: the link is tapped through it
// the page moves while the keyboard animates: measure until two looks agree
let lnk = await phoneOf('#lnk');
for (let i = 0; i < 10; i++) { await sleep(500); const again = await phoneOf('#lnk'); const same = Math.abs(again.x - lnk.x) < 1 && Math.abs(again.y - lnk.y) < 1; lnk = again; if (same) break; }
if (process.env.DEBUG_TAP) await js(`window.__rects = []; for (const t of ['touchstart', 'touchend', 'click']) document.addEventListener(t, () => window.__rects.push([t, JSON.stringify(document.querySelector('.screen__canvas canvas').getBoundingClientRect().toJSON()), document.activeElement && document.activeElement.className, innerHeight]), true);`);
await touch(lnk.x - 30, lnk.y);
if (process.env.DEBUG_TAP) console.log('rects', await js('JSON.stringify(window.__rects)'));
if (process.env.DEBUG_TAP) console.log('tap', lnk.x - 30, lnk.y, 'remote pointer', execFileSync('docker', ['exec', '-e', 'DISPLAY=:100', 'bilskirnir-desk-sindri', 'xdotool', 'getmouselocation'], { encoding: 'utf8' }).trim());
await sleep(2200);
ok(!!(await pages()).find((p) => /page2/.test(p.url)), 'a tap on a link opens its page');
await tapText(/Hand back/);
await sleep(2500);
ok(await js(`!document.querySelector('.screen.is-driving')`), 'Hand back: the screen is hers again');
shot('a6-back');

// ---- the log must be clean ----
let log = '';
try { log = adb('logcat', '-d', '-b', 'crash,main', '*:E'); } catch { ok(false, 'the emulator answered logcat'); }
const bad = log.split('\n').filter((l) => /FATAL EXCEPTION|AndroidRuntime|ANR in|Renderer.*crash|chromium.*(crash|gone)/i.test(l));
ok(!bad.length, `logcat is clean${bad.length ? `: ${bad[0].slice(0, 120)}` : ''}`);
ws.close();
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); }
console.log('\nall passed');
