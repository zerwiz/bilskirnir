// gate.mjs — the page checks of scripts/apk-gate.sh, run against the app's own WebView over its DevTools socket.
// Each result is a line `gate:<step>|PASS|FAIL|<detail>` the script folds into its report. Exits non-zero on any failure.
import crypto from 'node:crypto';
import { chromium } from 'playwright';

const { HALL, CDP, SECRET } = process.env;
let failed = 0;
const out = (step, ok, detail) => { console.log(`gate:${step}|${ok ? 'PASS' : 'FAIL'}|${detail}`); if (!ok) failed++; };
const token = (bot) => crypto.createHmac('sha256', SECRET).update(`mcp:${bot}`).digest('hex');
const tool = async (bot, name, args) => {
  const r = await fetch(`${HALL}/mcp/${bot}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token(bot)}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  return String((await r.json()).result?.content?.[0]?.text ?? '');
};
const step = async (name, f) => { const t = Date.now(); try { const d = await f(); out(name, true, `${d ?? 'ok'} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { out(name, false, String(e.message ?? e).split('\n')[0].slice(0, 200)); } };

const browser = await chromium.connectOverCDP(CDP);
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().startsWith(HALL)) ?? ctx.pages()[0];
const bad = [];
page.on('requestfailed', (r) => bad.push(`${r.url().replace(HALL, '')} ${r.failure()?.errorText}`));
page.on('response', (r) => { if (r.status() >= 400 && !/\/api\/(auth\/me|events)/.test(r.url())) bad.push(`${r.url().replace(HALL, '')} ${r.status()}`); });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

await step('page-load', async () => {
  await page.waitForLoadState('load', { timeout: 15_000 });
  const ms = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return Math.round(n.loadEventEnd); });
  if (!ms || ms > 15_000) throw new Error(`the page took ${ms} ms to finish loading`);
  await page.getByRole('button', { name: 'Docs', exact: true }).waitFor({ timeout: 15_000 });
  return `loaded in ${(ms / 1000).toFixed(1)} s, signed in, the Docs button is there`;
});

let botId; let doc;
await step('docs-panel', async () => {
  botId = (await page.evaluate(() => fetch('/api/bots').then((r) => r.json()))).bots[0].id;
  await page.getByRole('button', { name: 'Docs', exact: true }).click();
  await page.locator('.docs').waitFor({ timeout: 5000 });
  const box = await page.locator('.docs').boundingBox();
  const vp = await page.evaluate(() => [innerWidth, innerHeight]);
  if (box.width < vp[0] - 2) throw new Error(`the panel is ${box.width} px of ${vp[0]}: not a whole screen`);
  return `the panel fills the phone screen (${vp[0]}x${vp[1]})`;
});

await step('agent-writes-while-open', async () => {
  doc = JSON.parse(await tool(botId, 'doc_create', { title: 'APK runbook', kind: 'markdown', body: '# APKs\n\nBuild them.\n' }));
  await page.locator('.docs__tab.is-on', { hasText: 'APK runbook' }).waitFor({ timeout: 8000 });
  await tool(botId, 'doc_edit', { id: doc.id, append: '\n## Signing\n\nSign with the house key.\n', note: 'adding a section about signing' });
  await page.locator('.docs__said', { hasText: 'adding a section about signing' }).waitFor({ timeout: 8000 });
  await page.waitForFunction(() => document.querySelector('.docs-editor__area')?.value.includes('house key'), null, { timeout: 8000 });
  return 'the phone showed the new section and the note';
});

await step('undo-that', async () => {
  await page.evaluate(() => window.__ymirDocsHeard('Undo that.'));
  await page.waitForFunction(() => !document.querySelector('.docs-editor__area').value.includes('Signing'), null, { timeout: 8000 });
  return 'heard "Undo that.", the section went away';
});

await step('typing-on-the-phone', async () => {
  await page.getByLabel('Source of APK runbook').fill('# APKs\n\nBuild them twice.\n');
  await page.waitForTimeout(1200);
  const d = await page.evaluate((id) => fetch(`/api/docs/${id}`).then((r) => r.json()), doc.id);
  if (!d.body.includes('twice')) throw new Error('his typing did not reach the hall');
  return 'his typing reached the hall as one version';
});

await step('hostile-artifact', async () => {
  const hostile = `<div id="r">waiting</div><script>var o={};try{o.cookie=document.cookie}catch(e){o.cookie='blocked'}try{o.parent=String(parent.document.title)}catch(e){o.parent='blocked'}fetch('/api/docs').then(function(r){o.fetch='reached '+r.status}).catch(function(){o.fetch='blocked'}).then(function(){document.getElementById('r').textContent=JSON.stringify(o)})</script>`;
  await page.evaluate((b) => fetch('/api/docs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Hostile', kind: 'html', body: b }) }), hostile);
  await page.locator('.docs__tab', { hasText: 'Hostile' }).click();
  const seen = JSON.parse(await page.frameLocator('iframe.docs-frame').locator('#r', { hasText: '"fetch"' }).textContent({ timeout: 10_000 }));
  if (seen.fetch !== 'blocked' || seen.parent !== 'blocked' || /=/.test(seen.cookie)) throw new Error(`it reached something: ${JSON.stringify(seen)}`);
  return 'no cookie, no parent, no network';
});

await step('requests', async () => {
  if (bad.length) throw new Error(`requests that failed: ${bad.slice(0, 4).join('; ')}`);
  if (errors.length) throw new Error(`page errors: ${errors[0]}`);
  return 'every request returned, no page error';
});

await browser.close();
process.exit(failed ? 1 : 0);
