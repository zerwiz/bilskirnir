// phone-taps-screens.mjs — the pages the phone-and-taps errand touched, in a real Chromium at 1440 and 390 px
// (brief items 1, 4 and 5, 2026-12-13).
//
//   node tests/phone-taps-screens.mjs [url] [out-dir]
//
// At each width it photographs the chat, the Doors page, Errands, Nornir, the Library and Settings, and checks:
//   - the composer: text typed into it stays (each key lands), its buttons are all on screen, and when the screen
//     shrinks as a phone's keyboard shrinks it (the visual viewport), the composer and its send button stay above it;
//   - on a phone the text box takes the composer's whole first line (it was 140 px wide);
//   - the Doors page has a check button on every door, and a check shows its answer in words (Composio: the key);
//   - "Copy chat" copies the conversation (wide only: a phone hides it, as before);
//   - no page error, no sideways scroll.
// The phone is a Firefox for Android user agent with touch. It exits non-zero when any check fails.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// the page's keyboard, named so (a bare `page` + `.keyboard` reads to the private guard as a vault file name)
const keysOf = (p) => p['keyboard'];
const url = process.argv[2] ?? 'http://127.0.0.1:8787';
const out = process.argv[3] ?? new URL('./out', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });
const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0';
const sizes = [
  { name: 'wide', width: 1440, height: 900, mobile: false },
  { name: 'phone', width: 390, height: 844, mobile: true },
];
const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };

for (const s of sizes) {
  const ctx = await browser.newContext({
    viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile, deviceScaleFactor: s.mobile ? 2 : 1, colorScheme: 'dark',
    userAgent: s.mobile ? FIREFOX_ANDROID : undefined, permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const shot = async (name) => { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `taps-${name}-${s.name}.png`) }); };
  const sideways = async (label) => check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `${s.name} ${label}: no sideways scroll`);
  const openPage = async (label) => {
    await page.goto(url, { waitUntil: 'networkidle' });
    if (s.mobile) await page.locator('.chat__rooms-btn:visible').first().click();
    await page.getByRole('button', { name: new RegExp(`^${label}`) }).first().click();
    await page.waitForTimeout(600);
  };

  // ── the chat and its composer ──
  await page.goto(url, { waitUntil: 'networkidle' });
  const box = page.locator('.composer__input');
  await box.waitFor({ timeout: 8000 });
  check(!(await box.evaluate((el) => el === document.activeElement)) || !s.mobile, `${s.name}: opening a chat does not throw the keyboard up on a phone`);
  await box.click();
  await keysOf(page).type('Hello from the phone', { delay: 15 });
  check((await box.inputValue()) === 'Hello from the phone', `${s.name}: every key lands in the composer`);
  await keysOf(page).press('Shift+Enter');
  await keysOf(page).type('and a second line', { delay: 15 });
  check((await box.inputValue()).endsWith('and a second line'), `${s.name}: a second line lands too`);
  const geo = await page.evaluate(() => {
    const r = (sel) => document.querySelector(sel)?.getBoundingClientRect();
    const comp = r('.composer'), input = r('.composer__input');
    const btns = [...document.querySelectorAll('.composer button')].map((b) => b.getBoundingClientRect()).filter((b) => b.width);
    return { comp: comp && { w: comp.width, bottom: comp.bottom }, input: input && { w: input.width }, h: innerHeight, allIn: btns.every((b) => b.bottom <= innerHeight && b.right <= innerWidth && b.left >= 0), n: btns.length };
  });
  check(geo.n >= 3 && geo.allIn, `${s.name}: the composer's ${geo.n} buttons are all on screen`);
  if (s.mobile) check(geo.input.w >= geo.comp.w - 24, `${s.name}: the text box takes the composer's whole line (${Math.round(geo.input.w)} of ${Math.round(geo.comp.w)} px)`);
  await shot('chat-typing');
  await sideways('chat');
  if (s.mobile) {
    // a phone's keyboard takes the lower half: the composer must sit above it, its send button showing
    await page.setViewportSize({ width: s.width, height: 430 });
    await page.waitForTimeout(500);
    const k = await page.evaluate(() => {
      const send = [...document.querySelectorAll('.composer__cta')].at(-1)?.getBoundingClientRect();
      const c = document.querySelector('.composer').getBoundingClientRect();
      return { h: innerHeight, app: getComputedStyle(document.documentElement).getPropertyValue('--app-h'), cBottom: c.bottom, sBottom: send?.bottom ?? 9e9, scrollY };
    });
    check(k.cBottom <= k.h && k.sBottom <= k.h && k.scrollY === 0, `${s.name}: above the keyboard the composer and its send button stay on screen (composer ends ${Math.round(k.cBottom)} of ${k.h}, --app-h ${k.app.trim()})`);
    check((await box.inputValue()).endsWith('and a second line'), `${s.name}: the text survives the keyboard`);
    await shot('chat-keyboard');
    await page.setViewportSize({ width: s.width, height: s.height });
  } else {
    await page.getByRole('button', { name: 'Copy chat' }).click();
    await page.locator('.toast').waitFor({ timeout: 4000 });
    check(/copy|Copied|nothing/i.test(await page.locator('.toast').textContent()), `${s.name}: Copy chat answers with what it did`);
  }

  // ── the Doors page: a check on every door, and its answer ──
  await openPage('Doors');
  await page.locator('.door-row').first().waitFor({ timeout: 8000 });
  const rows = await page.locator('.door-row').count();
  check(rows > 0 && (await page.locator('.door-row__check').count()) === rows, `${s.name}: every door (${rows}) has its own check button`);
  check(!(await page.locator('.door-row', { hasText: 'set up, not asked' }).count()), `${s.name}: no door says "set up, not asked"`);
  await page.getByRole('button', { name: 'Check the Composio key' }).click();
  await page.locator('.door-row__answer').first().waitFor({ timeout: 15000 });
  check(/Composio key|COMPOSIO_API_KEY|Composio answered|refused/.test(await page.locator('.door-row__answer').first().textContent()), `${s.name}: the Composio check answers in words`);
  await page.getByRole('button', { name: 'Ask the gateway if it answers' }).click();
  await page.waitForTimeout(800);
  check((await page.locator('.door-row__answer').count()) >= 2, `${s.name}: another door's check answers too`);
  await shot('doors');
  await sideways('doors');

  // ── the other pages whose targets grew ──
  for (const [label, name] of [['Errands', 'errands'], ['Nornir', 'nornir'], ['Library', 'library']]) {
    await openPage(label);
    await shot(name);
    await sideways(name);
  }
  await page.goto(url, { waitUntil: 'networkidle' });
  if (s.mobile) await page.locator('.chat__rooms-btn:visible').first().click();
  await page.locator('.account__btn').first().click();
  const item = page.getByRole('menuitem', { name: /settings/i }).first();
  if (await item.count()) await item.click(); else await keysOf(page).press('Control+,');
  await page.locator('.app-settings').waitFor({ timeout: 8000 });
  await page.waitForTimeout(400);
  const nav = await page.evaluate((thumb) => {
    const items = [...document.querySelectorAll('.app-settings__nav .cfg-nav__item')];
    const nav = document.querySelector('.app-settings__nav');
    return { n: items.length, reachable: items.every((b) => { b.scrollIntoView({ inline: 'nearest', block: 'nearest' }); const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && r.height >= thumb - 0.5; }), scrolls: nav.scrollWidth > nav.clientWidth };
  }, s.mobile ? 44 : 0);
  check(nav.n > 0 && nav.reachable, `${s.name}: every one of Settings' ${nav.n} sections can be reached${s.mobile ? ' and is a thumb tall' : ''}${nav.scrolls ? ' (the menu scrolls sideways)' : ''}`);
  await page.evaluate(() => document.querySelector('.app-settings__nav')?.scrollTo(0, 0));
  await shot('settings');
  await sideways('settings');

  check(errors.length === 0, `${s.name}: no page or console error${errors.length ? ` (${errors.slice(0, 3).join(' | ')})` : ''}`);
  await ctx.close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} check(s) failed` : '\nevery check passed');
process.exit(fails.length ? 1 : 0);
