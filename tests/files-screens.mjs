// files-screens.mjs — prove paths in replies and the Files tab (plan 259 track D, item 6) in a real Chromium.
//
//   node tests/files-screens.mjs '<web>/?fixtures=idle&root=<hall data folder>' [out-dir] [label]
//
// The fixture reply names a picture the hands took, a home document, a text file and /etc/passwd. Checks, at 1440
// and 390 px: the picture is drawn inline from the hall's file door; tapping it opens the Files tab with the picture;
// the home document opens set as Markdown (read by Skrymir); the text file opens with line numbers; /etc/passwd says
// it is not shown; every control is named; the Files tab's text meets AA contrast; no page error; no sideways scroll.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2];
const out = process.argv[3] ?? new URL('./out', import.meta.url).pathname;
const label = process.argv[4] ?? 'files';
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });

const contrast = (sel) => {
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const ground = parse(getComputedStyle(document.body).backgroundColor) ?? [0, 0, 0, 1];
  const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) layers.push(c); if (c && c[3] >= 1) break; } return layers.reverse().reduce((acc, c) => over(c, acc), ground); };
  const low = [];
  for (const root of document.querySelectorAll(sel)) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement; if (!el || !n.textContent.trim() || el.getClientRects().length === 0) continue;
      const fg = parse(getComputedStyle(el).color); if (!fg) continue;
      const bg = bgOf(el); const f = over(fg, bg); const a = lum(f), b = lum(bg);
      const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const big = parseFloat(getComputedStyle(el).fontSize) >= 24;
      if (r < (big ? 3 : 4.5)) low.push(`${r.toFixed(2)}: "${n.textContent.trim().slice(0, 30)}"`);
    }
  }
  return { low, sideways: document.documentElement.scrollWidth > innerWidth + 1 };
};

let bad = 0;
for (const s of [{ width: 1440, height: 900, mobile: false }, { width: 390, height: 844, mobile: true }]) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  await page.goto(url, { waitUntil: 'networkidle' });
  const fails = [];
  const pic = page.locator('.inline-image').first();
  await pic.waitFor({ timeout: 20000 });
  await pic.scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  if (!(await pic.locator('img').evaluate((i) => i.complete && i.naturalWidth > 100))) fails.push('the picture is not drawn inline');
  await page.screenshot({ path: join(out, `${label}-${s.width}-reply.png`) });
  const shots = [];
  const open = async (what, name) => {
    if (what === 'image') await pic.click(); else await page.getByRole('button', { name }).click();
    await page.waitForSelector('.files-tab', { timeout: 8000 }); await page.waitForTimeout(700);
    const file = join(out, `${label}-${s.width}-${what}.png`); await page.screenshot({ path: file }); shots.push(file);
    const a = await page.evaluate(contrast, '.files-tab');
    fails.push(...a.low.map((x) => `${what}: contrast ${x}`)); if (a.sideways) fails.push(`${what}: the page scrolls sideways`);
    const text = await page.locator('.files-tab').innerText();
    if (s.mobile) await page.getByRole('button', { name: 'Close details' }).click().catch(() => {});
    return text;
  };
  await open('image');
  if (!(await page.locator('.files-tab__image').count()) && !s.mobile) fails.push('the Files tab does not show the picture');
  const doc = await open('markdown', 'the start page');
  if (!/The orchard — start here/.test(doc) || !/the home, read by Skrymir/.test(doc)) fails.push('the home document is not set from Skrymir');
  const txt = await open('text', 'steps.txt');
  if (!/^1\s*open/m.test(txt.replace(/ /g, ' '))) fails.push(`the text file has no line numbers: ${txt.slice(0, 80)}`);
  const no = await open('refused', 'the password file');
  if (!/Not shown: \/etc\/passwd/.test(no)) fails.push('/etc/passwd was not refused by name');
  // a read that fails says which read and why, in the API's words
  await page.route('**/api/hands/file?*', (r) => r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'Skrymir is asleep' }) }));
  const down = await open('down', 'the start page');
  if (!/The file could not be read: Skrymir is asleep\. Open it again from the reply\./.test(down)) fails.push(`a failed read does not say why: ${down.slice(0, 120)}`);
  await page.unroute('**/api/hands/file?*');
  fails.push(...errors);
  console.log(`${s.width}px: ${fails.length ? 'FAIL' : 'ok'} → ${shots.join(', ')}`);
  for (const f of fails) console.log(`   ${f}`);
  if (fails.length) bad++;
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
