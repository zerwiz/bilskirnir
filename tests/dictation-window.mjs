// dictation-window.mjs — dictate into the composer in a real Chromium, through the hall and Rödd's ear (plan 259 track D).
//
//   node tests/dictation-window.mjs [url] [wav] [out-dir]
//
// Chromium's fake microphone plays <wav> (default tests/ask-weather.wav). The test taps Dictate, lets it record, taps
// Stop dictation, and waits for the words in the composer. It photographs the composer at 1440 and 390 px and fails
// when no words arrive, when a page error is thrown, or when the mic button is under 44 px or unnamed.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/';
const wav = process.argv[3] ?? new URL('./ask-weather.wav', import.meta.url).pathname;
const out = process.argv[4] ?? new URL('./out', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe(),
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`] });

let bad = 0;
for (const s of [{ width: 1440, height: 900, mobile: false }, { width: 390, height: 844, mobile: true }]) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile, permissions: ['microphone'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  await page.goto(url, { waitUntil: 'networkidle' });
  const mic = page.getByRole('button', { name: 'Dictate' });
  await mic.waitFor({ timeout: 20000 });
  const box = await mic.boundingBox();
  const fails = [];
  // the hit area, measured where a finger lands: 21 px from the centre on each side must still be the mic
  const reach = box ? await page.evaluate(({ x, y }) => [[21, 0], [-21, 0], [0, 21], [0, -21]].every(([dx, dy]) => {
    const el = document.elementFromPoint(x + dx, y + dy); return !!el?.closest('[aria-label="Dictate"]');
  }), { x: box.x + box.width / 2, y: box.y + box.height / 2 }) : false;
  if (!reach) fails.push(`the mic button does not answer a 44 px touch (drawn ${box ? Math.round(box.height) : 0}px)`);
  await mic.click();
  await page.getByRole('button', { name: 'Stop dictation' }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: join(out, `dictation-${s.width}-recording.png`) });
  await page.getByRole('button', { name: 'Stop dictation' }).click();
  const t = Date.now();
  const box2 = page.getByRole('textbox', { name: /^Write to / });
  let words = '';
  while (Date.now() - t < 150_000) { words = await box2.inputValue(); if (words.trim()) break; await page.waitForTimeout(500); }
  await page.screenshot({ path: join(out, `dictation-${s.width}.png`) });
  if (!/weather/i.test(words)) fails.push(`no words came back (${JSON.stringify(words)})`);
  fails.push(...errors);
  console.log(`${s.width}px: ${fails.length ? 'FAIL' : 'ok'} — "${words}" in ${Math.round((Date.now() - t) / 1000)} s`);
  for (const f of fails) console.log(`   ${f}`);
  if (fails.length) bad++;
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
