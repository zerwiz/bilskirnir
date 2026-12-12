// preview-screens.mjs — prove the Preview tab (plan 259 track D, item 1) in a real Chromium at 1440 and 390 px.
//
//   node tests/preview-screens.mjs <web> [out-dir] [label]
//
// Run it after the browser hand has taken a few steps (the fix note says how). Checks: the Preview tab opens; the page's
// picture is drawn; the address and the steps are listed; every button is named and answers a 44 px touch; AA contrast
// on the tab's text; no sideways scroll; no page error.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2];
const out = process.argv[3] ?? new URL('./out', import.meta.url).pathname;
const label = process.argv[4] ?? 'preview';
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });

const audit = () => {
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const ground = parse(getComputedStyle(document.body).backgroundColor) ?? [0, 0, 0, 1];
  const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) layers.push(c); if (c && c[3] >= 1) break; } return layers.reverse().reduce((acc, c) => over(c, acc), ground); };
  const root = document.querySelector('.preview-tab'); if (!root) return { missing: true };
  const low = [], small = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const el = n.parentElement; if (!el || !n.textContent.trim() || el.getClientRects().length === 0) continue;
    const fg = parse(getComputedStyle(el).color); if (!fg) continue;
    const bg = bgOf(el); const f = over(fg, bg); const a = lum(f), b = lum(bg);
    const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (r < 4.5) low.push(`${r.toFixed(2)}: "${n.textContent.trim().slice(0, 30)}"`);
  }
  for (const b of document.querySelectorAll('.details__tabs button, .preview-tab button')) { const r = b.getBoundingClientRect(); if (r.height < 43.5) small.push(`${Math.round(r.height)}px ${b.textContent}`); }
  const img = root.querySelector('.preview-tab__shot');
  return { low, small, sideways: document.documentElement.scrollWidth > innerWidth + 1, drawn: !!img && img.complete && img.naturalWidth > 100,
    url: root.querySelector('.preview-tab__url')?.textContent ?? '', steps: root.querySelectorAll('.preview-tab__steps li').length };
};

let bad = 0;
for (const s of [{ width: 1440, height: 900, mobile: false }, { width: 390, height: 844, mobile: true }]) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  await page.goto(url, { waitUntil: 'networkidle' });
  if (s.mobile) await page.getByRole('button', { name: 'Show details' }).click();
  await page.locator('.details__tabs button', { hasText: /^Preview$/ }).click();
  await page.waitForSelector('.preview-tab', { timeout: 10000 });
  await page.waitForTimeout(1200);
  const a = await page.evaluate(audit);
  const fails = [];
  if (a.missing) fails.push('no Preview tab');
  if (!a.drawn) fails.push('the page is not drawn');
  if (!/^http:\/\/127\.0\.0\.1/.test(a.url)) fails.push(`no address: "${a.url}"`);
  if (a.steps < 2) fails.push(`${a.steps} steps listed`);
  if (a.sideways) fails.push('the page scrolls sideways');
  fails.push(...(a.low ?? []).map((x) => `contrast ${x}`), ...(a.small ?? []).map((x) => `target ${x}`), ...errors);
  const file = join(out, `${label}-${s.width}.png`);
  await page.screenshot({ path: file });
  // a preview that cannot be read says why, in the API's words
  await page.route('**/api/hands/preview?*', (r) => r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'the hands are resting' }) }));
  await page.locator('.details__tabs button', { hasText: /^Files$/ }).click();
  await page.locator('.details__tabs button', { hasText: /^Preview$/ }).click();
  await page.waitForTimeout(600);
  const said = await page.locator('.preview-tab__state').first().innerText().catch(() => '');
  if (!/The page could not be shown: the hands are resting\./.test(said)) fails.push(`a failed preview does not say why: "${said}"`);
  await page.unroute('**/api/hands/preview?*');
  console.log(`${s.width}px: ${fails.length ? 'FAIL' : 'ok'} → ${file}`);
  for (const f of fails) console.log(`   ${f}`);
  if (fails.length) bad++;
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
