// calls-screens.mjs — prove Your calls in a real Chromium at 1440 and 390 px.
//
//   node tests/calls-screens.mjs <url> <fixture-dir> [out-dir]
//
// Run against a test hall that reads the invented home of tests/calls-fixture.mjs. From the repository root, after
// `npm ci` and `npm run build -w web`:
//
//   npm i --no-save playwright
//   dir=$(node tests/calls-fixture.mjs)
//   (. "$dir/hall.env" && cd server && PORT=8798 exec node --import tsx src/index.ts) &
//   node tests/calls-screens.mjs http://127.0.0.1:8798 "$dir"
//   kill %1
//
// For each width it opens the page from its own address (#calls), sees one call from each of the four sources, picks an
// option and sends it (the done line shows), then answers a call whose door refuses and sees the door's words.
// Every scene is pictured and checked: no page error, no sideways scroll, every control named and at least 44 px.
// A send writes to the hall's home, so there is no default address, and a hall showing any call that is not the
// fixture's is left alone. The fixture directory must be one calls-fixture.mjs made, and the hall is checked before
// anything is written or reset.
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DOOR_ERROR, ownFixture, resetFixture } from './calls-fixture.mjs';

const [url, fixture, outArg] = process.argv.slice(2);
if (!url || !fixture) { console.error('usage: node tests/calls-screens.mjs <url> <fixture-dir> [out-dir]'); process.exit(2); }
try { ownFixture(fixture); } catch (e) { console.error(e.message); process.exit(2); }
const out = outArg ?? join(fixture, 'out');
const { chromium } = await import('playwright');
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });
const sizes = [
  { name: 'wide', width: 1440, height: 900, mobile: false },
  { name: 'phone', width: 390, height: 844, mobile: true },
];
const FIXTURE_IDS = ['C-001', 'D-0001', 'D-0002', 'P-7', 'S'];
/** The page at #calls and the ids of the calls its hall shows. */
async function openCalls(page) {
  try {
    await page.goto(`${url}/#calls`, { waitUntil: 'networkidle' });
    const answer = await page.request.get(`${url}/api/calls`);
    const calls = answer.ok() ? (await answer.json()).calls : [];
    return { status: answer.status(), ids: calls.map((c) => c.id.replace(/^S-.*/, 'S')).sort() };
  } catch {
    return { status: 'no answer', ids: [] };
  }
}
async function refuse({ status, ids }) {
  console.error(`calls-screens: ${url} does not read the fixture at ${fixture} (${status}: ${ids.join(' ') || 'no calls'}). Nothing was sent.`);
  await browser.close();
  process.exit(2);
}

// The hall check comes first: nothing is reset until the hall shows only the fixture's calls (fewer after a proof).
const first = await browser.newPage();
const seen = await openCalls(first);
if (!seen.ids.length || seen.ids.some((id) => !FIXTURE_IDS.includes(id))) await refuse(seen);
await first.close();
mkdirSync(out, { recursive: true });

const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };

async function audit(page, label) {
  const r = await page.evaluate(() => {
    const sideways = [document.documentElement, document.querySelector('.calls-view .tasks-view__scroll')]
      .some((el) => el && el.scrollWidth > el.clientWidth + 1);
    const small = [];
    for (const b of document.querySelectorAll('.calls-view button, .calls-view a, .calls-view summary, .calls-view select, .calls-view textarea')) {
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
  resetFixture(fixture); // every call open again
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile, deviceScaleFactor: s.mobile ? 2 : 1, colorScheme: 'dark' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // the browser logs the refused answer this proof asks for; every other console error counts
  page.on('console', (m) => { if (m.type() === 'error' && !(m.location().url.endsWith('/api/calls/answer') && m.text().includes('502'))) errors.push(m.text()); });
  const shot = async (name) => { await page.waitForTimeout(300); await page.screenshot({ path: join(out, `calls-${name}-${s.name}.png`) }); };
  const card = (id) => page.locator(`.call[data-call="${id}"]`);

  const shown = await openCalls(page);
  if (shown.ids.join(' ') !== FIXTURE_IDS.join(' ')) await refuse(shown);
  await card('C-001').waitFor({ timeout: 30_000 });
  check(await page.locator('.calls-view__title').innerText() === 'Your calls', `${s.name}: #calls opens Your calls`);
  for (const [id, source, what] of [['C-001', 'masterplan.md', 'a call table'], ['D-0001', 'D-0001.decision', 'the decisions ledger'], ['P-7', 'problems/mill.md', 'the problem register']]) {
    check((await card(id).locator('.call__source').innerText()).includes(source), `${s.name}: ${what} draws (${id})`);
  }
  await page.locator('.calls-view__older').click();
  const older = page.locator('.call', { hasText: 'lantern by the weir' });
  check((await older.locator('.call__source').innerText()).includes('7-the-orchard.md'), `${s.name}: a plan's "For the Allfather" item draws`);
  check(await card('C-001').locator('.call__option').first().innerText() === 'Green', `${s.name}: the recommended option is first`);
  await shot('list');
  await audit(page, `${s.name} list`);

  await card('C-001').getByRole('button', { name: 'Green', exact: true }).click();
  const send = card('C-001').locator('.call__send');
  check(await send.innerText() === 'Send answer: Green', `${s.name}: a pick waits for a second tap`);
  await shot('picked');
  await audit(page, `${s.name} picked`);
  await send.click();
  const done = page.locator('.call-done', { hasText: 'C-001 answered: Green.' });
  await done.waitFor({ timeout: 30_000 });
  check(/Committed and pushed\..*told/.test(await done.innerText()), `${s.name}: the done line says what was written and who was told`);
  check(await card('C-001').count() === 0, `${s.name}: the answered call leaves the list`);

  await card('D-0002').getByRole('button', { name: 'No, cover it', exact: true }).click();
  await card('D-0002').locator('.call__send').click();
  const error = card('D-0002').locator('.call__error');
  await error.waitFor({ timeout: 30_000 });
  check(await error.innerText() === DOOR_ERROR, `${s.name}: a door error is shown on its card`);
  check(await card('D-0002').locator('.call__send').isEnabled(), `${s.name}: the refused answer can be sent again`);
  await audit(page, `${s.name} done and error`);
  await error.scrollIntoViewIfNeeded();
  await shot('error');
  await page.locator('.calls-view .tasks-view__scroll').evaluate((el) => el.scrollTo(0, 0));
  await shot('done');
  check(errors.length === 0, `${s.name}: no page error${errors.length ? ` (${errors.slice(0, 3).join(' | ')})` : ''}`);
  await ctx.close();
}
await browser.close();
console.log(fails.length ? `\ncalls-screens: ${fails.length} failed` : '\ncalls-screens: every check held');
process.exit(fails.length ? 1 : 0);
