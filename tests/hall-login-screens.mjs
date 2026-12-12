// hall-login-screens.mjs — prove one login in a real Chromium (DevTools protocol) at 1440 and 390 px.
//
//   node tests/hall-login-screens.mjs [url] [out-dir]
//
// The browser plays the hall's proxy by sending its headers itself:
//   no-identity   a forwarding mark and nobody named → the sign-in page says Google through Composio is not set up
//   unavailable   the same, at /?login=unavailable (where /api/auth/google/start sends a browser back)
//   hall-named    the hall names the operator → straight into the hall, no sign-in page
// Each scene is checked for page and console errors, sideways scroll, and AA contrast on the sign-in text.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:8787';
const out = process.argv[3] ?? new URL('./out', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });
const mark = { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' };
const scenes = [
  { name: 'no-identity', path: '/', headers: mark, expect: '.signin__note' },
  { name: 'unavailable', path: '/?login=unavailable', headers: mark, expect: '.signin__note' },
  { name: 'hall-named', path: '/', headers: { ...mark, 'remote-email': process.env.HALL_AS ?? 'operator@example.test', 'remote-user': 'operator' }, expect: '.app' },
];
const audit = () => {
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (t, u) => [0, 1, 2].map((i) => t[i] * t[3] + u[i] * (1 - t[3])).concat(1);
  const ground = parse(getComputedStyle(document.documentElement).backgroundColor) ?? [0, 0, 0, 1];
  const bgOf = (el) => { const l = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) l.push(c); if (c && c[3] >= 1) break; } return l.reverse().reduce((a, c) => over(c, a), ground); };
  const low = [];
  for (const el of document.querySelectorAll('.signin__note, .signin__title, .signin__sub, .signin__error')) {
    const st = getComputedStyle(el); const fg = parse(st.color); if (!fg) continue;
    const bg = bgOf(el); const a = lum(over(fg, bg)), b = lum(bg); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const need = parseFloat(st.fontSize) >= 24 ? 3 : 4.5;
    if (r < need) low.push(`${r.toFixed(2)} < ${need}: ${el.className}`);
  }
  return { low, sideways: document.documentElement.scrollWidth > window.innerWidth + 1, google: !!document.querySelector('.signin__google') };
};
let bad = 0;
for (const s of [{ w: 1440, h: 900, m: false }, { w: 390, h: 844, m: true }]) {
  for (const sc of scenes) {
    const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, isMobile: s.m, hasTouch: s.m, extraHTTPHeaders: sc.headers });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    await page.goto(url + sc.path, { waitUntil: 'networkidle' });
    try { await page.locator(sc.expect).first().waitFor({ timeout: 10000 }); } catch { errors.push(`${sc.expect} never appeared`); }
    await page.waitForTimeout(500);
    const file = join(out, `hall-login-${s.w}-${sc.name}.png`);
    await page.screenshot({ path: file });
    const a = await page.evaluate(audit);
    const fails = [...errors, ...a.low.map((x) => `contrast ${x}`), ...(a.sideways ? ['sideways scroll'] : []), ...(a.google ? ['the Google button is offered'] : [])];
    console.log(`${s.w}px ${sc.name}: ${fails.length ? 'FAIL' : 'ok'} → ${file}`);
    for (const f of fails) console.log(`   ${f}`);
    if (fails.length) bad++;
    await ctx.close();
  }
}
await browser.close();
process.exit(bad ? 1 : 0);
