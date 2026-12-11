// library-screens.mjs — prove the Library in a real Chromium (driven over the DevTools protocol) at 1440 and 390 px.
//
//   node tests/library-screens.mjs [url] [out-dir] [label]
//
// For each width it opens the hall, goes to the Library, and for each scene takes a picture and checks:
//   - no page error and no console error;
//   - no sideways scroll;
//   - every button in the Library has a name and is at least 44 px tall (the house's target size);
//   - every piece of text meets AA contrast against what it is drawn on (4.5:1, or 3:1 for large text).
// It exits non-zero when any check fails.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:8787';
const out = process.argv[3] ?? new URL('./out', import.meta.url).pathname;
const label = process.argv[4] ?? 'library';
mkdirSync(out, { recursive: true });

const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });

const sizes = [
  { name: 'wide', width: 1440, height: 900, mobile: false },
  { name: 'phone', width: 390, height: 844, mobile: true },
];

/** Each scene: a name and what to do to reach it, from the Library as it opens. */
const scenes = [
  { name: 'opens', act: async () => {} },
  { name: 'shelf', act: async (page, s) => {
    if (s.mobile && await page.locator('.library__back').count()) await page.locator('.library__back').click();
    await page.getByRole('button', { name: /^›?\s*Plans/ }).first().click();
    await page.locator('.library__tree .library__row').first().click();
    await page.waitForTimeout(500);
    const file = page.locator('.library__tree .library__row:not([aria-expanded])').first();
    if (await file.count()) await file.click();
    await page.waitForTimeout(700);
  } },
  { name: 'follows-a-link', act: async (page, s) => {
    if (s.mobile && await page.locator('.library__back').count()) await page.locator('.library__back').click();
    await page.locator('.library__row--start').click();
    await page.locator('a.library__ref').first().waitFor({ timeout: 5000 });
    const target = decodeURIComponent((await page.locator('a.library__ref').first().getAttribute('href')).slice('#library='.length));
    await page.locator('a.library__ref').first().click();
    await page.waitForFunction((t) => document.querySelector('.library__meta code')?.textContent === t, target, { timeout: 5000 });
  } },
  { name: 'plan-page', act: async (page) => {
    const plan = process.env.LIBRARY_PLAN ?? 'home/svartalfaheim/northwind/plans/101-the-orchard-map.md';
    await page.evaluate((p) => { location.hash = `#library=${encodeURIComponent(p)}`; }, plan);
    await page.locator('.library__plan').waitFor({ timeout: 8000 });
    await page.locator('.library__plan-cell--wide .library__state, .library__plan-threads').first().waitFor({ timeout: 8000 });
  } },
  { name: 'todo', act: async (page) => {
    await page.evaluate(() => { location.hash = `#library=${encodeURIComponent('home/life/personal/me/todo.md')}`; });
    await page.locator('.library__todo').waitFor({ timeout: 8000 });
    await page.getByText(/The live list is the board|so this file is the list|Neither the board nor the file/).waitFor({ timeout: 50000 });
  } },
  { name: 'conversation', act: async (page, s) => {
    if (s.mobile && await page.locator('.library__back').count()) await page.locator('.library__back').click();
    await page.getByLabel('Search the Library').fill(process.env.LIBRARY_CONV_SEARCH ?? 'lantern oil');
    await page.locator('.library__hits-head').waitFor({ timeout: 8000 });
    await page.locator('.library__hits-head + .library__hits .library__hit').first().click();
    await page.locator('.library__conv').waitFor({ timeout: 8000 });
    await page.waitForTimeout(300);
  } },
  { name: 'search', act: async (page, s) => {
    if (s.mobile && await page.locator('.library__back').count()) await page.locator('.library__back').click();
    await page.getByLabel('Search the Library').fill(process.env.LIBRARY_SEARCH ?? 'plan');
    await page.locator('.library__hit').first().waitFor({ timeout: 8000 });
    if (!s.mobile) await page.locator('.library__hit').first().click();
    await page.waitForTimeout(500);
  } },
  { name: 'search-cleared', act: async (page, s) => {
    if (await page.getByRole('button', { name: 'Clear the search' }).count()) await page.getByRole('button', { name: 'Clear the search' }).click();
  } },
  { name: 'rooms', act: async (page, s) => {
    if (s.mobile) await page.getByRole('button', { name: 'Show the rooms' }).click();
    if (s.mobile) await page.waitForTimeout(400);
    if (s.mobile) await page.screenshot({ path: join(out, `${label}-${s.width}-sidebar.png`) });
    await page.getByRole('button', { name: /^Rooms/ }).click();
    await page.locator('.plane .plane__state, .plane .plane__card').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(450); // the drawer's fold
  } },
  { name: 'threads', act: async (page, s) => {
    if (s.mobile) await page.getByRole('button', { name: 'Show the rooms' }).click();
    await page.getByRole('button', { name: /^Threads/ }).click();
    await page.locator('.plane .plane__state:not(:empty), .plane .plane__card').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
  } },
  { name: 'the-house', act: async (page, s) => {
    if (s.mobile) await page.getByRole('button', { name: 'Show the rooms' }).click();
    await page.getByRole('button', { name: 'The house' }).click();
    await page.getByText(/Heavy lanes|Models this machine can reach/).first().waitFor({ timeout: 15000 });
    await page.getByLabel('The model catalogue').scrollIntoViewIfNeeded();
    await page.waitForTimeout(450);
  } },
  { name: 'back-to-library', act: async (page, s) => {
    if (s.mobile) await page.getByRole('button', { name: 'Show the rooms' }).click();
    await page.getByRole('button', { name: 'Library' }).click();
    await page.waitForSelector('.library');
  } },
  { name: 'memory-ledger', act: async (page, s) => {
    if (s.mobile && await page.locator('.library__back').count()) await page.locator('.library__back').click();
    const head = page.getByRole('button', { name: /Memory ledger/ });
    if (await head.count()) { await head.click(); await page.waitForTimeout(300); await head.scrollIntoViewIfNeeded(); }
  } },
];

const audit = () => {
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const ground = parse(getComputedStyle(document.documentElement).backgroundColor) ?? [0, 0, 0, 1];
  const bgOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) layers.push(c); if (c && c[3] >= 1) break; }
    return layers.reverse().reduce((acc, c) => over(c, acc), ground);
  };
  const root = document.querySelector('.library') ?? document.querySelector('.plane') ?? document.querySelector('.house-view');
  if (!root) return { missing: true };
  // the sidebar's entries are targets too, when they are on screen
  const islands = [...document.querySelectorAll('.sidebar-island')].filter((b) => b.getBoundingClientRect().width > 0 && b.getBoundingClientRect().left >= 0);
  const low = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || seen.has(el) || !n.textContent.trim()) continue;
    seen.add(el);
    const st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none' || el.getClientRects().length === 0) continue;
    const fg = parse(st.color); if (!fg) continue;
    const bg = bgOf(el);
    const f = over(fg, bg);
    const a = lum(f), b = lum(bg);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(st.fontSize), bold = Number(st.fontWeight) >= 700;
    const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio < need) low.push(`${ratio.toFixed(2)} < ${need}: "${n.textContent.trim().slice(0, 40)}"`);
  }
  const small = [], nameless = [];
  for (const btn of root.querySelectorAll('button, a[href], [role="button"]')) {
    const r = btn.getBoundingClientRect();
    if (r.width === 0) continue;
    const name = (btn.getAttribute('aria-label') ?? btn.textContent ?? '').trim();
    if (!name) nameless.push(btn.outerHTML.slice(0, 80));
    if (btn.closest('.library__body, .tasks-view__header') && r.height < 43.5 && !btn.closest('.md, .details__sections')) small.push(`${Math.round(r.height)}px: ${name.slice(0, 40)}`);
  }
  for (const b of islands) { const h = b.getBoundingClientRect().height; if (h < 43.5) small.push(`${Math.round(h)}px: sidebar ${b.textContent.trim().slice(0, 30)}`); }
  return { low, small, nameless, sideways: document.documentElement.scrollWidth > window.innerWidth + 1 };
};

// LIBRARY_AS signs in as someone else first (the hall must run with DEV_LOGIN=1); LIBRARY_SCENES picks scenes by name
const only = (process.env.LIBRARY_SCENES ?? '').split(',').filter(Boolean);
const chosen = only.length ? scenes.filter((x) => only.includes(x.name)) : scenes;
let bad = 0;
for (const s of sizes) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  if (process.env.LIBRARY_AS) {
    const r = await ctx.request.post(`${url}/api/auth/dev`, { data: { email: process.env.LIBRARY_AS } });
    if (!r.ok()) throw new Error(`could not sign in as ${process.env.LIBRARY_AS}: ${r.status()}`);
  }
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  if (s.mobile) await page.getByRole('button', { name: 'Show the rooms' }).click();
  await page.getByRole('button', { name: 'Library' }).click();
  await page.waitForSelector('.library');
  await page.waitForTimeout(1200);
  for (const scene of chosen) {
    await scene.act(page, s);
    const file = join(out, `${label}-${s.width}-${scene.name}.png`);
    await page.screenshot({ path: file });
    const a = await page.evaluate(audit);
    const fails = [...errors.splice(0), ...(a.missing ? ['the Library is not on the page'] : []), ...(a.sideways ? ['the page scrolls sideways'] : []),
      ...(a.low ?? []).map((x) => `contrast ${x}`), ...(a.small ?? []).map((x) => `target ${x}`), ...(a.nameless ?? []).map((x) => `no name: ${x}`)];
    console.log(`${s.width}px ${scene.name}: ${fails.length ? 'FAIL' : 'ok'} → ${file}`);
    for (const f of fails) console.log(`   ${f}`);
    if (fails.length) bad++;
  }
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
