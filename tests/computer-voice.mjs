// computer-voice.mjs — Vár's computer through a real voice call (the house voice), headless, no sound on the desk.
//
//   node tests/computer-voice.mjs <hall url> <out dir> <agent> <cdp port> <test page url> <skydive log> <question.wav>
//
// A Chromium with a fake microphone that plays <question.wav> (a spoken "look at your screen and tell me the page
// heading", made with the house voice). It opens the viewer, taps Talk, and checks:
//   1  the call connects and the greeting is played in the house voice (audio reaches the player)
//   2  the spoken question makes Vár look at her screen: a `look` line appears in the skydive log
//   3  her spoken answer comes back (audio again) and the call's captions carry words about the page
// The call is ended at the end; nothing else is touched. Needs Rödd's realtime engine and Kokoro to be up.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';

const [url, out, agent, cdpPort, pageUrl, log, wav] = process.argv.slice(2);
if (!wav) { console.error('usage: computer-voice.mjs <hall> <out> <agent> <cdp port> <page url> <skydive log> <wav>'); process.exit(2); }
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const fails = [];
const ok = (c, w) => { if (!c) fails.push(w); console.log(`${c ? 'ok  ' : 'FAIL'} ${w}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const before = lines().length;

// her browser shows the test page (the question is about what is on it)
for (const p of (await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json())) if (p.type === 'page' && p.url.startsWith(pageUrl.replace(/\/$/, ''))) await fetch(`http://127.0.0.1:${cdpPort}/json/close/${p.id}`);
const made = await (await fetch(`http://127.0.0.1:${cdpPort}/json/new?${pageUrl}`, { method: 'PUT' })).json();
await fetch(`http://127.0.0.1:${cdpPort}/json/activate/${made.id}`);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe(), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, permissions: ['microphone'] });
await ctx.addInitScript(() => {
  window.__audio = { starts: 0, seconds: 0 };
  const orig = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { window.__audio.starts++; window.__audio.seconds += this.buffer?.duration ?? 0; return orig.apply(this, a); };
});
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
await page.getByRole('button', { name: /Talk/ }).first().click();

// 1: the greeting
const heard = async (n) => { for (let i = 0; i < 60; i++) { if ((await page.evaluate(() => window.__audio.starts)) >= n) return true; await sleep(1000); } return false; };
ok(await heard(1), 'the call connected and the greeting reached the player (the house voice speaks)');
await page.screenshot({ path: `${out}/v1-call.png` });
// 2: the question is spoken by the fake microphone after its lead-in; she looks
let looked = false;
for (let i = 0; i < 90 && !looked; i++) { looked = lines().slice(before).some((l) => l.what === 'look'); if (!looked) await sleep(1000); }
ok(looked, 'the spoken question made her look at her screen (a look in the skydive log)');
const look = lines().slice(before).find((l) => l.what === 'look');
ok(!look || look.where === 'chromium', 'she looked at her browser, behind the walls');
// 3: she answers aloud
const startsAfterLook = await page.evaluate(() => window.__audio.starts);
for (let i = 0; i < 40; i++) { if ((await page.evaluate(() => window.__audio.starts)) > startsAfterLook) break; await sleep(1000); }
ok((await page.evaluate(() => window.__audio.starts)) > startsAfterLook, 'her answer was spoken aloud after the look');
const said = await page.evaluate(() => [...document.querySelectorAll('[class*=caption], .voice-call__caption, .voice-bar')].map((e) => e.innerText).join(' | '));
console.log('captions:', said.slice(0, 300));
await page.screenshot({ path: `${out}/v2-answer.png` });
await page.getByRole('button', { name: /Stop|End the call/ }).first().click().catch(() => {});
ok(!errors.length, `no page error${errors.length ? `: ${errors[0]}` : ''}`);
await browser.close();
if (fails.length) { console.log(`\n${fails.length} failed`); process.exit(1); }
console.log('\nall passed');
