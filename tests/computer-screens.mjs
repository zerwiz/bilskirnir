// computer-screens.mjs — the computer view on a phone, in a real Chromium with touch, against a real hall and a real desk.
//
//   node tests/computer-screens.mjs <hall url> <out dir> <agent name> <cdp port of her browser> <page url that has an input#q, a#lnk, #val, #ent>
//
//   e.g. node tests/computer-screens.mjs http://127.0.0.1:8787 /tmp/out Vár 9300 http://127.0.0.1:18790/
//
// The page has: input#q, a link a#lnk to page2.html, #val (the input's value) and #ent (how many Enter presses).
// It proves, at 390 px (a phone, touch):
//   1  the view is a real page: opaque, covering the whole screen, with nothing of the chat showing through
//   2  the header fits: the way out, the name, Full screen and the voice button do not overlap and none leaves the screen
//   3  Full screen: no header, the screen fills the width, a small bar floats (Talk, Exit, Take control)
//   4  Take control: the bar says so (Hand back), and a tap on a text field raises the phone's keyboard by itself
//   5  what is typed arrives in the remote field; Backspace and Enter arrive too
//   6  a tap on a link opens the page
//   7  Hand back returns the screen to her
// Throw-away data only: it types into the page it was given, and nothing else.
import { chromium } from 'playwright';
import { WebSocket } from 'ws';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const [url, out, agent, cdpPort, pageUrl] = process.argv.slice(2);
if (!pageUrl) { console.error('usage: computer-screens.mjs <hall> <out> <agent> <cdp port> <page url>'); process.exit(2); }
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const fails = [];
const ok = (cond, what) => { if (!cond) fails.push(what); console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); };

// her browser, asked through its DevTools door (the test's own eyes, not the phone's)
const pages = async () => (await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json()).filter((p) => p.type === 'page');
const mine = async () => (await pages()).find((p) => p.url.startsWith(pageUrl.replace(/\/$/, '')) && !/page2/.test(p.url));
const cdp = async (expr, target) => {
  const p = target ?? await mine();
  if (!p) return null;
  return new Promise((resolve) => {
    const ws = new WebSocket(p.webSocketDebuggerUrl);
    ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } })));
    ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.id === 1) { ws.close(); resolve(m.result?.result?.value); } });
    ws.on('error', () => resolve(null));
  });
};

// a fresh test page in her browser: the ones an earlier run left are closed first
for (const p of await pages()) if (p.url.startsWith(pageUrl.replace(/\/$/, ''))) await fetch(`http://127.0.0.1:${cdpPort}/json/close/${p.id}`);
await fetch(`http://127.0.0.1:${cdpPort}/json/new?${pageUrl}`, { method: 'PUT' });
await new Promise((r) => setTimeout(r, 1200));

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'dark' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`${url}/api/auth/me`);
await page.goto(url, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Show the rooms' }).click();
await page.getByText(new RegExp(`${agent} · `)).first().click();
await page.waitForTimeout(500);
await page.locator('.chat__pill').click();
await page.getByText('Open computer').click();
await page.waitForSelector('.screen.is-live', { timeout: 25000 });
await page.waitForTimeout(1200);
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
await shot('1-watch');

// 1 + 2: a real page, a header that fits
const view = await page.evaluate(() => {
  const r = document.querySelector('.viewer').getBoundingClientRect();
  const bg = getComputedStyle(document.querySelector('.viewer')).backgroundColor;
  const boxes = ['.viewer__close', '.viewer__title', '.viewer__full', '.viewer__voice, .viewer__voice-group'].map((s) => { const e = document.querySelector(s); const b = e?.getBoundingClientRect(); return b && { s, l: b.left, t: b.top, r: b.right, b: b.bottom }; });
  return { w: r.width, h: r.height, innerW: innerWidth, innerH: innerHeight, bg, boxes, z: getComputedStyle(document.querySelector('.viewer')).position };
});
ok(view.w === view.innerW && view.h === view.innerH && view.z === 'fixed', 'the view covers the whole screen');
ok(/^rgb\(/.test(view.bg), `the view is opaque (${view.bg})`);
const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
let clash = false;
for (let i = 0; i < view.boxes.length; i++) for (let j = i + 1; j < view.boxes.length; j++) if (view.boxes[i] && view.boxes[j] && overlap(view.boxes[i], view.boxes[j])) clash = true;
ok(!clash, 'the header buttons do not overlap');
ok(view.boxes.every((b) => b && b.l >= 0 && b.r <= view.innerW), 'nothing in the header leaves the screen');
ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'no sideways scroll');

// 3: full screen
await page.getByRole('button', { name: 'Full screen' }).first().click();
await page.waitForTimeout(700);
ok(await page.evaluate(() => getComputedStyle(document.querySelector('.viewer__top')).display === 'none'), 'full screen: the header is gone');
const full = await page.evaluate(() => { const v = document.querySelector('.screen__view').getBoundingClientRect(); const c = document.querySelector('.screen__chin').getBoundingClientRect(); return { vw: v.width, innerW: innerWidth, chinBottom: c.bottom, innerH: innerHeight, chinW: c.width }; });
ok(Math.abs(full.vw - full.innerW) < 1.5, 'full screen: the screen fills the width');
ok(full.chinW < full.innerW - 8 && full.chinBottom <= full.innerH, 'full screen: a small bar floats over it');
ok(await page.getByRole('button', { name: /Talk to|Talk/ }).first().isVisible(), 'full screen: the voice is in the bar');
await shot('2-full');

// 4: take control
await page.getByRole('button', { name: 'Take control' }).click();
await page.waitForSelector('.screen.is-driving.is-live', { timeout: 25000 });
await page.waitForTimeout(1200);
ok(await page.getByRole('button', { name: /Hand back/ }).isVisible(), 'control: the bar offers Hand back');
await shot('3-control');
const target = await mine();
ok(!!target, 'her browser has the test page');
await fetch(`http://127.0.0.1:${cdpPort}/json/activate/${target.id}`);
await page.waitForTimeout(1500);
// where a point of her page is on the phone: her window's origin + the browser's own chrome, scaled to the view
const phoneOf = async (selector) => {
  const r = await cdp(`(() => { const e = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify({ x: e.left + e.width / 2, y: e.top + e.height / 2, sx: window.screenX, sy: window.screenY + (window.outerHeight - window.innerHeight) }); })()`);
  const e = JSON.parse(r);
  const geo = JSON.parse(await cdp('JSON.stringify({ sw: screen.width, sh: screen.height })'));
  const v = await page.evaluate(() => { const b = document.querySelector('.screen__view').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height }; });
  return { x: v.l + ((e.sx + e.x) / geo.sw) * v.w, y: v.t + ((e.sy + e.y) / geo.sh) * v.h };
};
const input = await phoneOf('#q');
await page.touchscreen.tap(input.x, input.y);
await page.waitForTimeout(2000);
ok(await cdp('document.activeElement && document.activeElement.id') === 'q', 'a tap reaches the remote text field (it takes the focus)');
ok(await page.evaluate(() => document.activeElement?.classList.contains('screen__capture')), 'the tap on a text field raised the phone keyboard on its own');
ok((await page.locator('.screen').first().getAttribute('class')).includes('has-kbd'), 'the screen knows the keyboard is open');
await shot('4-keyboard');

// 5: typing, Backspace, Enter
await page.keyboard.type('hello', { delay: 60 });
await page.waitForTimeout(700);
ok(await cdp('document.getElementById("q").value') === 'hello', 'the word typed on the phone appears in the remote field');
await page.keyboard.press('Backspace');
await page.waitForTimeout(400);
ok(await cdp('document.getElementById("q").value') === 'hell', 'Backspace deletes a letter in the remote field');
await page.keyboard.press('Enter');
await page.waitForTimeout(500);
ok(await cdp('document.getElementById("ent").textContent') === 'enter: 1', 'Enter reaches the remote field');
await shot('5-typed');

// 6: a link
const link = await phoneOf('#lnk');
await page.touchscreen.tap(link.x - 30, link.y);
await page.waitForTimeout(2000);
const two = (await pages()).find((p) => /page2/.test(p.url));
ok(!!two, 'a tap on a link opens its page');
await shot('6-link');

// 7: hand back
await page.getByRole('button', { name: /Hand back/ }).click();
await page.waitForSelector('.screen:not(.is-driving).is-live', { timeout: 15000 });
await page.waitForTimeout(600);
await shot('7-back');
ok(await page.getByRole('button', { name: 'Take control' }).first().isVisible(), 'Hand back: the screen is hers again');
ok(!errors.length, `no page error${errors.length ? `: ${errors[0]}` : ''}`);
await browser.close();
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); }
console.log('\nall passed');
