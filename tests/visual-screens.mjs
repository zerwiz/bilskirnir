// visual-screens.mjs — prove the inline visuals (plan 259 track D, item 3) in a real Chromium at 1440 and 390 px.
//
//   node tests/visual-screens.mjs [url] [out-dir] [label]     (the dev web face with ?fixtures)
//
// For each width it opens the hall with the sample replies, and checks:
//   - every visual is drawn: two charts, an HTML view and a Markdown view; the broken chart says why and shows its source;
//   - each frame is sandboxed without same-origin, and from inside it the hall cannot be read nor the network reached;
//   - a frame's script ran (the HTML view counted its rows) and the frame grew to its page;
//   - no page or console error from the hall, no sideways scroll, AA contrast on the visuals' own text, 44 px buttons.
// It exits non-zero when any check fails.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/?fixtures=idle';
const out = process.argv[3] ?? new URL('./out', import.meta.url).pathname;
const label = process.argv[4] ?? 'visual';
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });

const contrast = () => {
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const ground = parse(getComputedStyle(document.body).backgroundColor) ?? [0, 0, 0, 1];
  const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) layers.push(c); if (c && c[3] >= 1) break; } return layers.reverse().reduce((acc, c) => over(c, acc), ground); };
  const low = [], small = [];
  for (const root of document.querySelectorAll('.visual')) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement; if (!el || !n.textContent.trim()) continue;
      const st = getComputedStyle(el); if (el.getClientRects().length === 0) continue;
      const fg = parse(st.color); if (!fg) continue;
      const bg = bgOf(el); const f = over(fg, bg); const a = lum(f), b = lum(bg);
      const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (r < 4.5) low.push(`${r.toFixed(2)}: "${n.textContent.trim().slice(0, 30)}"`);
    }
    for (const b of root.querySelectorAll('button')) { const r = b.getBoundingClientRect(); if (r.height < 43.5) small.push(`${Math.round(r.height)}px ${b.textContent}`); }
  }
  return { low, small, sideways: document.documentElement.scrollWidth > innerWidth + 1, visuals: document.querySelectorAll('.visual').length,
    frames: [...document.querySelectorAll('iframe.visual__frame')].map((f) => ({ sandbox: f.getAttribute('sandbox'), h: f.getBoundingClientRect().height })),
    errors: [...document.querySelectorAll('.visual__error')].map((e) => e.textContent) };
};

let bad = 0;
for (const s of [{ width: 1440, height: 900, mobile: false }, { width: 390, height: 844, mobile: true }]) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|401|403|404|502|503|Content Security Policy/.test(m.text()) && !m.location()?.url?.startsWith('about:srcdoc')) errors.push(`console: ${m.text()}`); });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForSelector('.visual', { timeout: 20000 });
  await page.waitForTimeout(1500);
  const fails = [];
  const a = await page.evaluate(contrast);
  if (a.visuals < 5) fails.push(`only ${a.visuals} visuals drawn`);
  if (a.frames.length !== 3) fails.push(`${a.frames.length} frames, wanted 3`);
  for (const f of a.frames) { if (f.sandbox !== 'allow-scripts') fails.push(`frame sandbox is "${f.sandbox}"`); if (f.h < 100) fails.push(`a frame did not grow (${f.h}px)`); }
  if (!a.errors.some((e) => /not valid JSON/.test(e))) fails.push('the broken chart did not say why');
  if (a.sideways) fails.push('the page scrolls sideways');
  fails.push(...a.low.map((x) => `contrast ${x}`), ...a.small.map((x) => `target ${x}`));
  // inside each frame: its script ran, the hall is out of reach, the network is shut
  for (const fr of page.frames().filter((f) => f !== page.mainFrame())) {
    const r = await fr.evaluate(async (api) => {
      let parentRead = 'blocked'; try { void window.parent.document.title; parentRead = 'READ'; } catch { /* opaque origin */ }
      let net = 'blocked'; try { await fetch(api); net = 'REACHED'; } catch { /* CSP */ }
      let cookie = 'blocked'; try { cookie = document.cookie === '' ? 'empty' : 'READ'; } catch { /* sandboxed */ }
      return { parentRead, net, cookie, text: document.body.innerText.slice(0, 200) };
    }, new URL('/api/me', url).href);
    if (r.parentRead !== 'blocked') fails.push('a frame read the hall');
    if (r.net !== 'blocked') fails.push('a frame reached the network');
    if (r.cookie === 'READ') fails.push('a frame read a cookie');
    if (/The queue/.test(r.text) && !/3 waiting in all/.test(r.text)) fails.push('the HTML view\'s script did not run');
  }
  fails.push(...errors);
  const first = page.locator('.visual').first();
  await first.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const file = join(out, `${label}-${s.width}.png`);
  await page.screenshot({ path: file });
  const file2 = join(out, `${label}-${s.width}-more.png`);
  await page.locator('.visual').nth(2).scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  await page.screenshot({ path: file2 });
  console.log(`${s.width}px: ${fails.length ? 'FAIL' : 'ok'} → ${file}, ${file2}`);
  for (const f of fails) console.log(`   ${f}`);
  if (fails.length) bad++;
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
