// desktop-screens.mjs — prove the desktop hand's handover card and Preview (plan 259 track D, item 2) in a real Chromium.
//
//   node tests/desktop-screens.mjs <web> <out-dir> <phase>
//     phase "card":    a handover card waits; photograph it at 1440 and 390, check it names the keyboard and mouse,
//                      offers no "always", and its buttons are named and 44 px; then tap Allow at 1440 (his tap).
//     phase "preview": the Preview tab shows the desktop hand's window and steps, at 1440 and 390, while it is held:
//                      the lock reads "Driving your desktop" and "Take back my desktop" is on screen; at 390 it is
//                      tapped, and the tab says "The desktop is yours again." and the lock "Your desktop".
//     phase "notset":  on a machine screenctl refuses, the Preview tab names why.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [url, out, phase] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });
let bad = 0;
for (const s of (phase === 'card' ? [{ width: 390, height: 844, mobile: true }, { width: 1440, height: 900, mobile: false }] : [{ width: 1440, height: 900, mobile: false }, { width: 390, height: 844, mobile: true }])) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const fails = [];
  if (phase === 'card') {
    const card = page.locator('.card', { hasText: /keyboard and mouse/ }).last();
    await card.waitFor({ timeout: 10000 });
    await card.scrollIntoViewIfNeeded();
    const text = await card.innerText();
    if (/always/i.test(text)) fails.push('the handover card offers "always"');
    for (const b of await card.locator('button').all()) { const r = await b.boundingBox(); const n = (await b.innerText()).trim() || (await b.getAttribute('aria-label')); if (!n) fails.push('a nameless button'); if (r && r.height < 43.5) fails.push(`${Math.round(r.height)}px button "${n}"`); }
    await page.screenshot({ path: join(out, `desktop-card-${s.width}.png`) });
    if (!s.mobile) await card.getByRole('button', { name: /^Allow/ }).click();
    await page.waitForTimeout(800);
  } else if (phase === 'preview') {
    if (s.mobile) await page.getByRole('button', { name: 'Show details' }).click();
    await page.locator('.details__tabs button', { hasText: /^Preview$/ }).click();
    await page.waitForSelector('.preview-tab__shot', { timeout: 10000 }); await page.waitForTimeout(800);
    const t = await page.locator('.preview-tab').innerText();
    if (!/Driving your desktop/.test(t)) fails.push('the lock does not say the desktop is being driven');
    const back = page.locator('.preview-tab').getByRole('button', { name: 'Take back my desktop' });
    if (!s.mobile && !(await page.locator('.approval-card').getByRole('button', { name: 'Take back my desktop' }).count())) fails.push('the allowed handover card has no "Take back my desktop"');
    if (!(await back.isVisible())) fails.push('no "Take back my desktop" on screen');
    const bb = await back.boundingBox(); if (!bb || bb.height < 43.5) fails.push(`"Take back my desktop" is ${bb ? Math.round(bb.height) : 0}px tall`);
    if (!/Pasted into The orchard map - Notes: \d+ characters/.test(t)) fails.push('the paste step is not listed by its length');
    await page.screenshot({ path: join(out, `desktop-preview-${s.width}.png`) });
    if (s.mobile) {
      await back.click();
      await page.getByText('The desktop is yours again.').waitFor({ timeout: 8000 }).catch(() => fails.push('no "The desktop is yours again." after the tap'));
      await page.waitForTimeout(600);
      const after = await page.locator('.preview-tab').innerText();
      if (/Driving your desktop/.test(after) || !/Your desktop/.test(after)) fails.push('the lock still says it is being driven');
      if (await back.count()) fails.push('"Take back my desktop" is still there after the tap');
      await page.screenshot({ path: join(out, `desktop-taken-back-${s.width}.png`) });
    }
  } else if (phase === 'notset') {
    if (s.mobile) await page.getByRole('button', { name: 'Show details' }).click();
    await page.locator('.details__tabs button', { hasText: /^Preview$/ }).click();
    await page.waitForSelector('.preview-tab', { timeout: 10000 }); await page.waitForTimeout(600);
    const t = await page.locator('.preview-tab').innerText();
    if (!/Desktop control is not set up on this machine: screenctl doctor refuses on this session: Wayland\./.test(t)) fails.push(`the not-set state is not named: ${t.slice(0, 160)}`);
    await page.screenshot({ path: join(out, `desktop-notset-${s.width}.png`) });
  }
  fails.push(...errors);
  console.log(`${phase} ${s.width}px: ${fails.length ? 'FAIL' : 'ok'}`);
  for (const f of fails) console.log(`   ${f}`);
  if (fails.length) bad++;
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
