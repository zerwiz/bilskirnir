// fleet-board-screens.mjs — prove the Fleet board in a real Chromium at 1440 and 390 px (plan 419 parts 7 and 8).
//
//   node tests/fleet-board-screens.mjs [url] [out-dir]
//
// Run against a test hall that reads the invented fleet of tests/fleet-board-fixture.mjs through Ymir's fleet doors.
// From the repository root, after `npm ci` and `npm run build -w web`, with YMIR_DOORS naming a Ymir checkout or
// release that has bin/fleet/room.sh and tell-all.sh (zerwiz/ymir plan 419):
//
//   npm i --no-save playwright
//   node tests/fleet-board-fixture.mjs /tmp/fleet-proof
//   (cd server && . /tmp/fleet-proof/hall.env && PORT=8799 YMIR_RUNTIME_DIR="$YMIR_DOORS" node --import tsx src/index.ts) &
//   node tests/fleet-board-screens.mjs http://127.0.0.1:8799 /tmp/fleet-proof/out
//   kill %1
//
// For each width it opens the board from its own address (#fleet), sees every machine with its verdict, sees a
// holding machine's reasons and a silent machine named, sees the work with its progress, asks one machine's agents
// to pause and sees the preview (who it reaches, who it does not) — and CANCELS: this proof never sends a line.
// Every scene is pictured and checked: no page error, no sideways scroll, every control named and at least 44 px.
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
    for (const b of document.querySelectorAll('.fleet-view button, .fleet-view a, .fleet-view summary, .fleet-view select, .fleet-view textarea')) {
      const box = b.getBoundingClientRect();
      if (!box.width || !box.height) continue;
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
  // a send would leave the proof: refuse any tell that is not a dry run
  await page.route('**/api/fleet-board/tell', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    if (!body.dryRun) { fails.push('a real send was attempted'); return route.abort(); }
    return route.continue();
  });
  const shot = async (name, full = false) => { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `fleet-${name}-${s.name}.png`), fullPage: full }); };

  await page.goto(`${url}/#fleet`, { waitUntil: 'networkidle' });
  // a hall with no board to show says why at once, not as a 30 s wait for a card that never comes
  const board = await page.request.get(`${url}/api/fleet-board`);
  if (!board.ok()) {
    const why = (await board.json().catch(() => ({}))).error ?? board.statusText();
    console.error(`fleet-board-screens: the board answered ${board.status()}: ${why}\nPoint the hall's YMIR_RUNTIME_DIR at a Ymir that has bin/fleet/room.sh and tell-all.sh (see this file's header).`);
    await browser.close();
    process.exit(2);
  }
  await page.locator('.fleet-machine').first().waitFor({ timeout: 30_000 });
  check(await page.locator('.fleet-view__title').innerText() === 'Fleet board', `${s.name}: #fleet opens the Fleet board`);
  const machines = await page.locator('.fleet-machine').count();
  check(machines >= 2, `${s.name}: every fleet machine has a card (${machines})`);
  check(await page.locator('.fleet-machine.is-hold .fleet-reasons li').count() > 0, `${s.name}: a holding machine names its reasons`);
  check(await page.locator('.fleet-machine.is-silent').count() > 0, `${s.name}: a silent machine is named, not hidden`);
  check(await page.locator('.fleet-meter__label', { hasText: 'Workers' }).count() >= 1, `${s.name}: workers against the budget are shown`);
  await shot('machines');
  await audit(page, `${s.name} machines`);

  await page.locator('.fleet-agents summary').first().click();
  check(await page.locator('.fleet-agent').count() > 0, `${s.name}: a machine's agents open, each with its task or "no task"`);
  await page.locator('.fleet-claims').scrollIntoViewIfNeeded();
  check(await page.locator('.fleet-claim').count() > 0, `${s.name}: the work on the board is listed`);
  check(await page.locator('.fleet-claim__progress').count() > 0, `${s.name}: a claim shows its progress`);
  await shot('work');
  await page.getByRole('tab', { name: /^Done today/ }).click();
  check(await page.locator('.fleet-claim.is-done .fleet-claim__pr').count() > 0, `${s.name}: a finished task shows its PR`);
  await page.getByRole('tab', { name: /^In hand/ }).click();

  const pause = page.locator('.fleet-machine.is-hold .fleet-machine__acts button', { hasText: /^Pause/ }).first();
  await pause.click();
  await page.locator('.fleet-confirm').waitFor({ timeout: 30_000 });
  const what = await page.locator('.fleet-confirm__what').innerText();
  check(/Pause.*reaches \d+ agent/.test(what), `${s.name}: the preview says whom a pause reaches (${what.slice(0, 80)})`);
  check(await page.locator('.fleet-confirm button', { hasText: /^Send to/ }).count() === 1, `${s.name}: the send waits for a second tap`);
  await page.locator('.fleet-confirm').scrollIntoViewIfNeeded();
  await shot('pause-preview');
  await audit(page, `${s.name} preview`);
  await page.locator('.fleet-confirm button', { hasText: 'Cancel' }).click();
  check(await page.locator('.fleet-confirm').count() === 0, `${s.name}: Cancel sends nothing and closes the preview`);

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.tasks-view__scroll').evaluate((el) => el.scrollTo(0, 0));
  await shot('full', true);
  check(errors.length === 0, `${s.name}: no page error${errors.length ? ` (${errors.slice(0, 3).join(' | ')})` : ''}`);
  await ctx.close();
}
await browser.close();
console.log(fails.length ? `\nfleet-board-screens: ${fails.length} failed` : '\nfleet-board-screens: every check held');
process.exit(fails.length ? 1 : 0);
