// plane-screens.mjs — prove the Rooms and Threads pages in a real Chromium at 1440 and 390 px (brief item 3, 2026-12-13).
//
//   PLANE_STANDIN=<stand-in url> node tests/plane-screens.mjs [url] [out-dir]
//
// Run against a hall whose plane is tests/plane-standin.mjs (its invented rooms and threads). For each width it:
//   - opens Threads, sees rows with a status chip and an age, opens the failed thread, sees its output (the command's
//     own words) and its actions, taps "Retry this thread" and sees the plane's answer;
//   - opens the running thread and sees the output follow the run (a new line arrives while it is open);
//   - opens Rooms, taps a need and lands on its thread, opens a room, sees its threads and taps "Switch it off…";
//   - on a phone, every opened view has a Back button that returns to the list.
// Every scene is pictured and checked: no page error, no sideways scroll, every button named and at least 44 px tall.
// It exits non-zero when any check fails.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:8787';
const out = process.argv[3] ?? new URL('./out', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });
const sizes = [
  { name: 'wide', width: 1440, height: 900, mobile: false },
  { name: 'phone', width: 390, height: 844, mobile: true },
];
const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };

async function audit(page, label) {
  const r = await page.evaluate(() => {
    const sideways = document.documentElement.scrollWidth > window.innerWidth + 1;
    const small = [];
    for (const b of document.querySelectorAll('.plane button, .plane a, .plane summary')) {
      const box = b.getBoundingClientRect();
      if (!box.width || !box.height) continue; // not drawn
      const name = (b.getAttribute('aria-label') || b.textContent || '').trim();
      if (!name || box.height < 44 - 0.5) small.push(`${name.slice(0, 40) || '(no name)'} ${Math.round(box.height)}px`);
    }
    return { sideways, small };
  });
  check(!r.sideways, `${label}: no sideways scroll`);
  check(r.small.length === 0, `${label}: every control named and ≥ 44 px${r.small.length ? ` (${r.small.join('; ')})` : ''}`);
}

for (const s of sizes) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile, deviceScaleFactor: s.mobile ? 2 : 1, colorScheme: 'dark' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async (name) => { await page.waitForTimeout(250); await page.screenshot({ path: join(out, `plane-${name}-${s.name}.png`) }); };
  const openSidebarPage = async (label) => {
    if (s.mobile) await page.locator('.chat__rooms-btn:visible').first().click();
    await page.getByRole('button', { name: new RegExp(`^${label}`) }).first().click();
  };

  // each width begins on the stand-in's first ground, since the last width's writes changed it
  if (process.env.PLANE_STANDIN) await fetch(`${process.env.PLANE_STANDIN}/__reset`, { method: 'POST' });
  await page.goto(url, { waitUntil: 'networkidle' });

  // ── Threads ──
  await openSidebarPage('Threads');
  await page.locator('.pthread').first().waitFor({ timeout: 8000 });
  check(await page.locator('.pthread .pchip').count() > 0, `${s.name}: thread rows carry a status chip`);
  check((await page.locator('.pthread__when').first().textContent())?.trim().length > 0, `${s.name}: thread rows carry an age`);
  await shot('threads');
  await audit(page, `${s.name} threads`);

  await page.getByRole('tab', { name: /Needs you/ }).click();
  await page.locator('.pthread', { hasText: 'The lantern check' }).first().click();
  await page.locator('.ptx__pre').first().waitFor({ timeout: 8000 });
  check((await page.locator('.ptx__pre').first().textContent()).includes('no lantern list yet'), `${s.name}: the failed thread shows its output`);
  check(await page.getByRole('button', { name: 'Retry this thread' }).isVisible(), `${s.name}: the failed thread offers Retry`);
  check(await page.getByRole('button', { name: 'Archive this thread' }).isVisible(), `${s.name}: the failed thread offers Archive`);
  if (s.mobile) check(!(await page.locator('.plane-split__list').isVisible()), `${s.name}: the opened thread takes the screen`);
  await shot('thread-open');
  await audit(page, `${s.name} thread`);
  await page.getByRole('button', { name: 'Retry this thread' }).click();
  await page.locator('.plane-said').waitFor({ timeout: 8000 });
  check((await page.locator('.plane-said').textContent()).includes('Retrying'), `${s.name}: Retry lands and the plane's answer is shown`);
  await shot('thread-retried');
  if (s.mobile) {
    await page.getByRole('button', { name: /Back to the threads/ }).click();
    check(await page.locator('.plane-split__list').isVisible(), `${s.name}: Back returns to the list`);
  }

  await page.getByRole('tab', { name: /^All/ }).click();
  // grouped as Cloudroom groups: Pinned first, then each project, with a sub-thread drawn under its parent
  const heads = (await page.locator('.pgroup__btn .pgroup__label').allTextContents()).map((x) => x.trim());
  check(heads[0] === 'Pinned' && heads.includes('northwind'), `${s.name}: threads are grouped, Pinned first, then by project (${heads.join(', ')})`);
  check(await page.locator('.pthread-row--child', { hasText: 'Count the lanterns' }).count() === 1, `${s.name}: a sub-thread sits under its parent`);
  await page.locator('.pgroup__btn', { hasText: 'northwind' }).click();
  check(await page.locator('.pthread', { hasText: 'Map the east row' }).count() === 0, `${s.name}: a project's group folds away`);
  await page.locator('.pgroup__btn', { hasText: 'northwind' }).click();
  check(await page.locator('.pthread', { hasText: 'Map the east row' }).count() === 1, `${s.name}: and opens again`);
  await shot('threads-grouped');
  await page.locator('.pthread', { hasText: 'The orchard news' }).first().click();
  await page.locator('.ptx').waitFor({ timeout: 8000 });
  const before = await page.locator('.ptx > li').count();
  await page.waitForTimeout(9000);
  check(await page.locator('.ptx > li').count() > before, `${s.name}: a running thread's output follows the run`);
  await shot('thread-running');
  if (s.mobile) await page.getByRole('button', { name: /Back to the threads/ }).click();

  await page.locator('.pthread', { hasText: 'Map the east row' }).first().click();
  await page.locator('.ptx__bubble').first().waitFor({ timeout: 8000 });
  check(await page.locator('.plane-reply textarea').isVisible(), `${s.name}: a chat thread can be written to`);
  await page.locator('.plane-reply textarea').fill('Yes, order them.');
  await page.getByRole('button', { name: 'Send to the thread' }).click();
  await page.locator('.ptx__msg--user', { hasText: 'Yes, order them.' }).waitFor({ timeout: 8000 });
  check(true, `${s.name}: a reply reaches the thread and shows in its output`);
  await page.locator('.plane-detail .pthread', { hasText: 'Count the lanterns' }).click();
  await page.locator('.plane-detail__title', { hasText: 'Count the lanterns' }).waitFor({ timeout: 8000 });
  check(true, `${s.name}: a sub-thread opens from its parent`);
  await shot('thread-chat');

  // ── Rooms ──
  await openSidebarPage('Rooms');
  await page.locator('.pthread').first().waitFor({ timeout: 8000 });
  await shot('rooms');
  await audit(page, `${s.name} rooms`);
  const need = page.locator('.pthread--need').first();
  if (await need.count()) {
    await need.click();
    await page.locator('.plane-detail__title').waitFor({ timeout: 8000 });
    check(true, `${s.name}: a need opens what it names`);
    // Back from a thread goes to its room, then to the list; on a wide screen the list stays beside it
    for (let i = 0; i < 2; i++) {
      const back = page.getByRole('button', { name: /Back to the (room|rooms)$/ });
      if (await back.count()) await back.first().click(); else break;
    }
    if (s.mobile) check(await page.locator('.plane-split__list').isVisible(), `${s.name}: Back returns to the rooms`);
  }
  await page.locator('.pthread', { hasText: 'The orchard news' }).first().click();
  await page.getByRole('heading', { name: 'The orchard news' }).waitFor({ timeout: 8000 });
  check(await page.locator('.plane-detail .pthread').count() > 0, `${s.name}: a room lists its threads`);
  check(await page.getByRole('button', { name: /Switch it (off|back on)/ }).isVisible(), `${s.name}: a room can be switched off or on`);
  await shot('room-open');
  await audit(page, `${s.name} room`);
  await page.getByRole('button', { name: /Switch it off/ }).click();
  await page.locator('.plane-said').waitFor({ timeout: 8000 });
  check((await page.locator('.plane-said').textContent()).includes('off until you resume'), `${s.name}: switching a room off lands`);
  await page.getByRole('button', { name: /Switch it back on/ }).click();
  await page.locator('.plane-said', { hasText: 'back on its schedule' }).waitFor({ timeout: 8000 });
  check(true, `${s.name}: switching a room back on lands`);
  await page.locator('.plane-detail .pthread').first().click();
  await page.locator('.plane-detail .ptx').waitFor({ timeout: 8000 });
  check(true, `${s.name}: a room's thread opens to its output`);

  // a thread is archived from its row, without opening it
  await openSidebarPage('Threads');
  await page.getByRole('tab', { name: /^All/ }).click();
  await page.getByRole('button', { name: 'Archive the thread A thread of another place' }).click();
  await page.locator('.plane-list .plane-said').waitFor({ timeout: 8000 });
  check((await page.locator('.plane-list .plane-said').textContent()).includes('Archived'), `${s.name}: a row's archive button archives the thread`);
  await shot('threads-archived');

  check(errors.length === 0, `${s.name}: no page or console error${errors.length ? ` (${errors.slice(0, 3).join(' | ')})` : ''}`);
  await ctx.close();
}
await browser.close();
console.log(fails.length ? `\n${fails.length} check(s) failed` : '\nevery check passed');
process.exit(fails.length ? 1 : 0);
