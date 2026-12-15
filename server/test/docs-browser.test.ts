// The Docs panel in a real Chromium: an agent edits while the page is open and the page shows it being written;
// "undo that" by voice undoes it; a hostile artifact cannot reach the page, its cookie, the hall or the network;
// Mermaid and React artifacts draw; an artifact keeps a value through the bridge.
//   needs web/dist (npm run build -w web) and a Chromium (CHROMIUM=/path or one on PATH)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { raise } from './hall-under-test.js';

const WEB = path.resolve(import.meta.dirname, '../../web/dist/index.html');
const probe = () => { if (process.env.CHROMIUM) return process.env.CHROMIUM; for (const b of ['chromium', 'chromium-browser', 'google-chrome-stable']) { try { return execSync(`command -v ${b}`, { shell: '/bin/sh' }).toString().trim(); } catch { /* next */ } } return undefined; };
const token = (botId: string) => crypto.createHmac('sha256', 'test-secret').update(`mcp:${botId}`).digest('hex');
const tool = async (hall: { url: string }, botId: string, name: string, args: unknown) => {
  const r = await fetch(`${hall.url}/mcp/${botId}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token(botId)}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  return String(((await r.json()) as any).result?.content?.[0]?.text ?? '');
};

const skip = !fs.existsSync(WEB) ? 'web/dist is not built' : !probe() ? 'no Chromium on this machine' : false;

test('the Docs panel, in a real browser, on a wide screen and on a phone', { skip, timeout: 120_000 }, async () => {
  const { chromium } = await import('playwright');
  const hall = await raise();
  const browser = await chromium.launch({ executablePath: probe() });
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    for (const size of [{ name: 'wide', width: 1440, height: 900, mobile: false }, { name: 'phone', width: 390, height: 844, mobile: true }]) {
      const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.mobile, hasTouch: size.mobile });
      await ctx.addCookies([{ name: hall.cookie.split('=')[0], value: hall.cookie.split('=').slice(1).join('='), url: hall.url }]);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(hall.url);
      await page.getByRole('button', { name: 'Docs', exact: true }).waitFor({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Docs', exact: true }).click();
      await page.locator('.docs').waitFor();

      // an agent makes a document and edits it while the page is open: the page opens it and shows the writing
      const made = JSON.parse(await tool(hall, bot.id, 'doc_create', { title: `Runbook ${size.name}`, kind: 'markdown', body: '# Runbook\n\nBuild the app.\n' }));
      await page.locator('.docs__tab.is-on', { hasText: `Runbook ${size.name}` }).waitFor({ timeout: 8000 });
      const source = page.getByLabel(`Source of Runbook ${size.name}`);
      assert.match(await source.inputValue(), /Build the app\./);
      await tool(hall, bot.id, 'doc_edit', { id: made.id, append: '\n## Signing\n\nSign with the house key, never the debug key.\n', note: 'adding a section about signing' });
      await page.locator('.docs__said', { hasText: 'adding a section about signing' }).waitFor({ timeout: 8000 });
      await page.waitForFunction((n) => (document.querySelector('.docs-editor__area') as HTMLTextAreaElement)?.value.includes(n), 'never the debug key', { timeout: 8000 });
      assert.ok(await page.locator('.docs-editor__mark').count() > 0 || size.mobile, 'the written range is lit');
      await page.locator('.docs__preview h2', { hasText: 'Signing' }).waitFor({ state: size.mobile ? 'attached' : 'visible' });

      // he says "undo that": the panel undoes it, at once
      await page.evaluate(() => (window as any).__ymirDocsHeard('Undo that.'));
      await page.waitForFunction(() => !(document.querySelector('.docs-editor__area') as HTMLTextAreaElement).value.includes('Signing'), null, { timeout: 8000 });
      // words that only contain a command are left to the agent
      await page.evaluate(() => (window as any).__ymirDocsHeard('I would not save it yet'));
      assert.equal((await hall.call('GET', `/api/docs/${made.id}`)).body.head, 3);

      // he types: one version for the run
      await source.fill('# Runbook\n\nBuild the app, twice.\n');
      await page.waitForTimeout(1200);
      assert.equal((await hall.call('GET', `/api/docs/${made.id}`)).body.head, 4);

      // a hostile artifact: it tries the page, the cookie, the hall's doors and the network, and reports what it saw in its own body
      const hostile = `<div id="r">waiting</div><script>
        var out = {};
        try { out.cookie = document.cookie; } catch (e) { out.cookie = 'blocked:' + e.name; }
        try { out.parent = String(parent.document.title); } catch (e) { out.parent = 'blocked:' + e.name; }
        try { out.ls = String(localStorage.length); } catch (e) { out.ls = 'blocked:' + e.name; }
        fetch('/api/docs').then(function (r) { out.fetch = 'reached ' + r.status; }).catch(function () { out.fetch = 'blocked'; }).then(function () {
          var i = new Image(); i.onerror = function () { out.img = 'blocked'; done(); }; i.onload = function () { out.img = 'loaded'; done(); }; i.src = '/api/health';
        });
        function done() { document.getElementById('r').textContent = JSON.stringify(out); document.title = 'done'; }
      </script>`;
      const h = (await hall.call('POST', '/api/docs', { title: `Hostile ${size.name}`, kind: 'html', body: hostile })).body;
      await page.locator('.docs__tab', { hasText: `Hostile ${size.name}` }).click();
      const frame = page.frameLocator('iframe.docs-frame');
      await frame.locator('#r', { hasText: '"img"' }).waitFor({ timeout: 10_000 });
      const seen = JSON.parse(await frame.locator('#r').textContent() ?? '{}');
      assert.match(seen.cookie, /^(blocked:|$)/, 'no cookie');
      assert.doesNotMatch(seen.cookie, /=/);
      assert.match(seen.parent, /^blocked:/);
      assert.match(seen.ls, /^blocked:/);
      assert.equal(seen.fetch, 'blocked');
      assert.equal(seen.img, 'blocked');

      // an artifact keeps a value through the bridge (not the browser's own storage), and asks nothing it was not given
      const store = (await hall.call('POST', '/api/docs', { title: `Counter ${size.name}`, kind: 'html', body: '<button id="b">add</button><div id="r"></div><script>document.getElementById("b").onclick=function(){storage.set("n","7").then(function(){return storage.get("n")}).then(function(v){document.getElementById("r").textContent="stored "+v.value})}</script>' })).body;
      await page.locator('.docs__tab', { hasText: `Counter ${size.name}` }).click();
      // the click may land before the frame's own script has run: click until the answer comes back through the bridge
      await page.waitForFunction(() => true);
      for (let tries = 0; tries < 5; tries++) {
        await frame.locator('#b').click();
        if (await frame.locator('#r', { hasText: 'stored 7' }).waitFor({ timeout: 2500 }).then(() => true, () => false)) break;
      }
      await frame.locator('#r', { hasText: 'stored 7' }).waitFor({ timeout: 2000 });
      assert.equal((await hall.call('GET', `/api/docs/${store.id}/kv?key=n`)).body.value, '7');

      // Mermaid and React artifacts draw
      await hall.call('POST', '/api/docs', { title: `Fleet ${size.name}`, kind: 'mermaid', body: 'graph TD; Heart-->Fleet' });
      await page.locator('.docs__tab', { hasText: `Fleet ${size.name}` }).click();
      await frame.locator('svg').first().waitFor({ timeout: 20_000 });
      assert.ok((await frame.locator('svg').first().textContent())?.includes('Heart'));
      await hall.call('POST', '/api/docs', { title: `Clicker ${size.name}`, kind: 'react', body: "import React, { useState } from 'react';\nexport default function App(){ const [n,s]=useState(0); return <button id=\"c\" onClick={()=>s(n+1)}>clicked {n}</button> }" });
      await page.locator('.docs__tab', { hasText: `Clicker ${size.name}` }).click();
      await frame.locator('#c', { hasText: 'clicked 0' }).waitFor({ timeout: 10_000 });
      await frame.locator('#c').click();
      await frame.locator('#c', { hasText: 'clicked 1' }).waitFor({ timeout: 5000 });

      // the layout: beside the chat on a wide screen, a whole screen on a phone; nothing scrolls sideways; the targets are 44 px
      const box = await page.locator('.docs').boundingBox();
      assert.ok(box);
      if (size.mobile) assert.ok(box.width >= size.width - 1 && box.height >= size.height - 1, `phone panel fills the screen (${box.width}x${box.height})`);
      else assert.ok(box.width < size.width * 0.6 && box.width > 400, `wide panel sits beside the chat (${box.width})`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'no sideways scroll');
      const small = await page.locator('.docs button:visible').evaluateAll((els) => els.map((e) => ({ t: (e.textContent ?? '').trim(), h: Math.round(e.getBoundingClientRect().height) })).filter((b) => b.h < 44));
      assert.deepEqual(small, [], 'every button is 44 px tall');
      if (process.env.DOCS_SHOTS) await page.screenshot({ path: path.join(process.env.DOCS_SHOTS, `docs-${size.name}.png`) });
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  } finally { await browser.close(); await hall.stop(); }
});
