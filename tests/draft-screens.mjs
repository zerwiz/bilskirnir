// draft-screens.mjs — prove the draft block (plan 259 track D, item 4) in a real Chromium at 1440 and 390 px.
//
//   node tests/draft-screens.mjs [url] [out-dir] [label]     (the dev web face with ?fixtures)
//
// Checks: four draft blocks drawn (open, edited, handed, refused); the open email is editable and "Send my edits"
// wakes only after an edit; the handed one is closed and says the gate sends only on his yes; the refused one says
// why; every field and button is named and at least 44 px; AA contrast on the blocks' text; no sideways scroll; no
// page error. It exits non-zero when any check fails.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/?fixtures=idle';
const out = process.argv[3] ?? new URL('./out', import.meta.url).pathname;
const label = process.argv[4] ?? 'draft';
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });

const audit = () => {
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const ground = parse(getComputedStyle(document.body).backgroundColor) ?? [0, 0, 0, 1];
  const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) layers.push(c); if (c && c[3] >= 1) break; } return layers.reverse().reduce((acc, c) => over(c, acc), ground); };
  const low = [], small = [], nameless = [];
  const blocks = [...document.querySelectorAll('.draft-block')];
  for (const root of blocks) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement; if (!el || !n.textContent.trim() || el.getClientRects().length === 0) continue;
      if (el.closest('button:disabled')) continue; // a disabled control is exempt from contrast (WCAG 1.4.3)
      const fg = parse(getComputedStyle(el).color); if (!fg) continue;
      const bg = bgOf(el); const f = over(fg, bg); const a = lum(f), b = lum(bg);
      const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (r < 4.5) low.push(`${r.toFixed(2)}: "${n.textContent.trim().slice(0, 30)}"`);
    }
    for (const el of root.querySelectorAll('button, input, textarea')) {
      const r = el.getBoundingClientRect(); if (r.height < 43.5) small.push(`${Math.round(r.height)}px ${el.tagName} ${el.textContent || el.getAttribute('aria-label') || ''}`);
      const name = el.tagName === 'BUTTON' ? el.textContent.trim() : (el.getAttribute('aria-label') || el.closest('label')?.textContent?.trim());
      if (!name) nameless.push(el.outerHTML.slice(0, 60));
    }
  }
  return { n: blocks.length, low, small, nameless, sideways: document.documentElement.scrollWidth > innerWidth + 1,
    texts: blocks.map((b) => b.innerText.replace(/\s+/g, ' ').slice(0, 400)) };
};

let bad = 0;
for (const s of [{ width: 1440, height: 900, mobile: false }, { width: 390, height: 844, mobile: true }]) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.draft-block', { timeout: 20000 });
  await page.waitForTimeout(800);
  const fails = [];
  const first = page.locator('.draft-block').first();
  const edits = first.getByRole('button', { name: /^Send my edits to/ });
  if (!(await edits.isDisabled())) fails.push('"Send my edits" is awake before any edit');
  await first.getByRole('textbox', { name: 'The words of the draft' }).fill('Hi Alex,\n\nCould we move to three seats from January, please?\n\nThanks,\nSam');
  if (await edits.isDisabled()) fails.push('"Send my edits" stays asleep after an edit');
  const a = await page.evaluate(audit);
  if (a.n !== 4) fails.push(`${a.n} draft blocks, wanted 4`);
  if (!/Hand to the letters gate for my yes/.test(a.texts[0] ?? '')) fails.push('the open email has no letters-gate button');
  if (!a.texts.some((t) => /Handed to the letters gate\. It is sent only when you say yes there\./.test(t))) fails.push('the handed draft does not say the gate waits for his yes');
  if (!a.texts.some((t) => /Not handed: nothing to do/.test(t))) fails.push('the refused draft does not say why');
  if (a.texts.some((t, i) => i === 1 && /Hand to the letters gate/.test(t))) fails.push('a post offers the letters gate');
  if (a.sideways) fails.push('the page scrolls sideways');
  fails.push(...a.low.map((x) => `contrast ${x}`), ...a.small.map((x) => `target ${x}`), ...a.nameless.map((x) => `no name: ${x}`), ...errors);
  await first.scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  const file = join(out, `${label}-${s.width}.png`);
  await page.screenshot({ path: file });
  await page.locator('.draft-block').nth(2).scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  const file2 = join(out, `${label}-${s.width}-more.png`);
  await page.screenshot({ path: file2 });
  console.log(`${s.width}px: ${fails.length ? 'FAIL' : 'ok'} → ${file}, ${file2}`);
  for (const f of fails) console.log(`   ${f}`);
  if (fails.length) bad++;
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
