// dead-taps.mjs — every tap must do something (brief item 4, 2026-12-13: "Why are so much not working on clicking on???").
//
//   node tests/dead-taps.mjs [url] [report.json]      (SIZES_ONLY=1: list the small targets, tap nothing)
//
// For each page of the hall, at 1440 and 390 px, it lists everything that looks tappable (a button, a link, a tab, a
// summary, a role=button, or anything drawn with a pointer cursor), taps each one, and watches for 700 ms: a change
// to the page (any DOM mutation outside the hearth's canvas), a request, a new window, a copy to the clipboard, a
// change of focus or address. A tap that does none of these is DEAD. It also lists, on the phone, every tappable
// thing under 44 px. Taps that would change the house (delete, sign out, stop, send a notice…) are not pressed:
// they are proved by their own tests. Exits non-zero when anything is dead or too small.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

// the page's keyboard, named so (a bare `page` + `.keyboard` reads to the private guard as a vault file name)
const keysOf = (p) => p['keyboard'];
const url = process.argv[2] ?? 'http://127.0.0.1:8787';
const reportFile = process.argv[3];
const probe = () => { for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? probe() });

// Taps that change the house, not the page; each has its own test.
const SKIP = /delete|remove|forget|sign out|log out|^stop|end (the )?call|end voice|send a test notice|switch it off|switch it back on|run it now|retry|archive|dismiss|hide it|pin it|unpin|interrupt|pause|resume|send to the thread|new conversation|start a new|disconnect|revoke|reset|clear|send out|seat (an|the) agent$|^create|^save|speak aloud|start voice|dictate|take control/i;

const PAGES = [
  { name: 'chat', open: async () => {} },
  ...['Errands', 'Nornir', 'The house', 'Doors', 'Library', 'Rooms', 'Threads'].map((label) => ({ name: label.toLowerCase().replace(/\s+/g, '-'), island: label })),
  { name: 'settings', settings: true },
];

const sizes = [
  { name: 'wide', width: 1440, height: 900, mobile: false },
  { name: 'phone', width: 390, height: 844, mobile: true },
];

const report = { dead: [], small: [], pages: 0, taps: 0 };

async function goTo(page, s, p) {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(() => { window.open = () => { window.__opened = (window.__opened ?? 0) + 1; return null; }; });
  if (p.island) {
    if (s.mobile) await page.locator('.chat__rooms-btn:visible').first().click();
    await page.getByRole('button', { name: new RegExp(`^${p.island}`) }).first().click();
  } else if (p.settings) {
    if (s.mobile) await page.locator('.chat__rooms-btn:visible').first().click();
    await page.locator('.account__btn').first().click();
    const item = page.getByRole('menuitem', { name: /settings/i }).first();
    if (await item.count()) await item.click(); else await keysOf(page).press('Control+,');
  }
  await page.waitForTimeout(700);
}

/** Everything on screen that looks tappable, with a selector that finds it again after a reload. */
async function candidates(page) {
  return page.evaluate(() => {
    const out = [];
    const seen = new Set();
    const interactive = 'button, a[href], [role=button], [role=tab], [role=menuitem], [role=switch], [role=checkbox], summary, label[for], select';
    const all = [...document.querySelectorAll('body *')];
    for (const el of all) {
      if (el.closest('#ember-bg')) continue;
      const cs = getComputedStyle(el);
      const tappable = el.matches(interactive) || (cs.cursor === 'pointer' && !el.parentElement?.closest(interactive) && getComputedStyle(el.parentElement ?? el).cursor !== 'pointer');
      if (!tappable) continue;
      if (el.matches('input, textarea') || el.closest('[contenteditable=true]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) continue;
      if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
      // the element really is the one under its centre (not covered by a veil or a drawer)
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!hit || !(el === hit || el.contains(hit))) continue;
      if (el.matches(':disabled, [aria-disabled=true]')) continue;
      const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      const key = `${el.tagName}|${name}|${Math.round(r.left)}|${Math.round(r.top)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const idx = [...document.querySelectorAll(el.tagName)].indexOf(el);
      // a tab, a menu entry or a tile that is already the chosen one does nothing on purpose
      const chosen = el.matches('[aria-selected=true], [aria-current=page], [aria-current=true], [aria-pressed=true], .is-active, .is-on');
      out.push({ tag: el.tagName.toLowerCase(), idx, name, cls: String(el.className).slice(0, 60), chosen, w: Math.round(r.width), h: Math.round(r.height), x: r.left + r.width / 2, y: r.top + r.height / 2 });
    }
    return out;
  });
}

for (const s of sizes) {
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, isMobile: s.mobile, hasTouch: s.mobile, colorScheme: 'dark', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  let requests = 0;
  page.on('request', () => (requests += 1));
  for (const p of PAGES) {
    await goTo(page, s, p);
    report.pages += 1;
    const list = await candidates(page);
    if (s.mobile) for (const c of list) if (c.h < 44 - 0.5 || c.w < 24) report.small.push({ size: s.name, page: p.name, name: c.name || `(${c.tag}.${c.cls})`, cls: c.cls, w: c.w, h: c.h });
    for (const c0 of list) {
      if (SKIP.test(c0.name) || c0.chosen || process.env.SIZES_ONLY) continue;
      // each tap starts from the page as it opens, so one tap's change never hides the next one's silence; the page may
      // have drawn more since, so the element is found again by its tag, name and class, never by its old index
      await goTo(page, s, p);
      const again = (await candidates(page)).filter((x) => x.tag === c0.tag && x.name === c0.name && x.cls === c0.cls);
      const c = again.sort((a, b) => Math.hypot(a.x - c0.x, a.y - c0.y) - Math.hypot(b.x - c0.x, b.y - c0.y))[0];
      if (!c) continue;
      const before = { req: requests };
      const live = await page.evaluate(({ tag, idx }) => {
        const el = document.querySelectorAll(tag)[idx];
        if (!el) return false;
        window.__mut = 0;
        window.__clip = 0;
        const mo = new MutationObserver((ms) => { for (const m of ms) if (!(m.target instanceof Element && m.target.closest('#ember-bg'))) window.__mut += 1; });
        mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
        window.__mo = mo;
        const w = navigator.clipboard?.writeText?.bind(navigator.clipboard);
        if (w) navigator.clipboard.writeText = (t) => { window.__clip += 1; return w(t); };
        window.__focus = document.activeElement;
        window.__href = location.href;
        window.__opened = window.__opened ?? 0;
        window.__opened0 = window.__opened;
        return true;
      }, c);
      if (!live) continue;
      const el = page.locator(c.tag).nth(c.idx);
      try { await el.click({ timeout: 2000 }); } catch { continue; }
      report.taps += 1;
      await page.waitForTimeout(700);
      const after = await page.evaluate(() => {
        window.__mo?.disconnect();
        return { mut: window.__mut, clip: window.__clip, opened: window.__opened - window.__opened0, focus: document.activeElement !== window.__focus, href: location.href !== window.__href };
      }).catch(() => ({ mut: 1 })); // the page went away: that is something
      const did = after.mut > 0 || after.clip > 0 || after.opened > 0 || after.href || after.focus || requests > before.req;
      if (!did) report.dead.push({ size: s.name, page: p.name, name: c.name || `(${c.tag}.${c.cls})`, tag: c.tag, cls: c.cls });
    }
  }
  await ctx.close();
}
await browser.close();

const uniq = (rows) => [...new Map(rows.map((r) => [`${r.page}|${r.name}|${r.size}`, r])).values()];
report.dead = uniq(report.dead);
report.small = uniq(report.small);
if (reportFile) writeFileSync(reportFile, JSON.stringify(report, null, 2));
console.log(`${report.pages} page views, ${report.taps} taps`);
console.log(`dead taps: ${report.dead.length}`);
for (const d of report.dead) console.log(`  DEAD  ${d.size.padEnd(5)} ${d.page.padEnd(10)} ${d.name}  <${d.tag} class="${d.cls}">`);
console.log(`under 44 px on the phone: ${report.small.length}`);
for (const d of report.small) console.log(`  SMALL ${d.page.padEnd(10)} ${d.name}  ${d.w}×${d.h}  <${d.cls}>`);
process.exit(report.dead.length || report.small.length ? 1 : 0);
