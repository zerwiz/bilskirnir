// gate.mjs — the page checks of scripts/apk-gate.sh, run against the app's own WebView over its DevTools socket
// (plain CDP: a WebView offers a page endpoint, not the browser endpoint Playwright wants).
// Each result is a line `gate:<step>|PASS|FAIL|<detail>` the script folds into its report. Exits non-zero on any failure.
import crypto from 'node:crypto';
import WebSocket from 'ws';

const { HALL, CDP, SECRET } = process.env;
let failed = 0;
const out = (step, ok, detail) => { console.log(`gate:${step}|${ok ? 'PASS' : 'FAIL'}|${detail}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const token = (bot) => crypto.createHmac('sha256', SECRET).update(`mcp:${bot}`).digest('hex');
const tool = async (bot, name, args) => {
  const r = await fetch(`${HALL}/mcp/${bot}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token(bot)}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  return String((await r.json()).result?.content?.[0]?.text ?? '');
};
const api = async (path, method = 'GET', body) => (await fetch(`${HALL}${path}`, { method, headers: { 'content-type': 'application/json', cookie: cookie }, body: body ? JSON.stringify(body) : undefined })).json();
let cookie = '';
{ const me = await fetch(`${HALL}/api/auth/me`); cookie = (me.headers.get('set-cookie') ?? '').split(';')[0]; }

// ---- a small CDP client on the page's own socket ----
let list = [];
for (let i = 0; i < 30 && !list.length; i++) { try { list = (await (await fetch(`${CDP}/json`)).json()).filter((t) => t.type === 'page'); } catch { /* not yet */ } if (!list.length) await sleep(500); }
if (!list.length) { out('webview', false, 'no page in the WebView'); process.exit(1); }
const ws = new WebSocket(list[0].webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, CDP.replace('http', 'ws')));
await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
let seq = 0; const pending = new Map(); const events = [];
ws.on('message', (m) => { const d = JSON.parse(m); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } else if (d.method) events.push(d); });
const send = (method, params = {}) => new Promise((r, j) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.delete(id)) j(new Error(`no answer to ${method} in 20 s`)); }, 20_000); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description?.split('\n')[0] ?? 'script error'); return r.result?.result?.value; };
const until = async (expr, ms = 10_000, what = expr) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return; await sleep(250); } throw new Error(`timed out waiting for ${what}`); };
await send('Runtime.enable'); await send('Network.enable'); await send('Log.enable');
const step = async (name, f) => { const t = Date.now(); try { const d = await f(); out(name, true, `${d ?? 'ok'} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { out(name, false, String(e.message ?? e).split('\n')[0].slice(0, 220)); } };
const btn = (label) => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})`;
const typeInto = (sel, text) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(el, ${JSON.stringify(text)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

let botId; let doc;
await step('page-load', async () => {
  await until(`document.readyState === 'complete'`, 15_000, 'the page to finish loading');
  const ms = await ev(`Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd)`);
  if (!ms || ms > 15_000) throw new Error(`the page took ${ms} ms to finish loading`);
  await until(`!!(${btn('Docs')})`, 15_000, 'the Docs button (signed in)');
  return `loaded in ${(ms / 1000).toFixed(1)} s, signed in, the Docs button is there`;
});
await step('docs-panel', async () => {
  botId = (await ev(`fetch('/api/bots').then(r => r.json())`)).bots[0].id;
  await ev(`${btn('Docs')}.click()`);
  await until(`!!document.querySelector('.docs')`, 5000, 'the panel');
  const [w, iw, ih] = await ev(`[document.querySelector('.docs').getBoundingClientRect().width, innerWidth, innerHeight]`);
  if (w < iw - 2) throw new Error(`the panel is ${w} px of ${iw}: not a whole screen`);
  return `the panel fills the phone screen (${iw}x${ih})`;
});
await step('agent-writes-while-open', async () => {
  doc = JSON.parse(await tool(botId, 'doc_create', { title: 'APK runbook', kind: 'markdown', body: '# APKs\n\nBuild them.\n' }));
  await until(`document.querySelector('.docs__tab.is-on')?.textContent.includes('APK runbook')`, 8000, 'the new document');
  await tool(botId, 'doc_edit', { id: doc.id, append: '\n## Signing\n\nSign with the house key.\n', note: 'adding a section about signing' });
  await until(`document.querySelector('.docs__said')?.textContent.includes('adding a section about signing')`, 8000, 'the note');
  await until(`document.querySelector('.docs-editor__area')?.value.includes('house key')`, 8000, 'the new section');
  return 'the phone showed the new section and the note';
});
await step('undo-that', async () => {
  await ev(`window.__ymirDocsHeard('Undo that.')`);
  await until(`!document.querySelector('.docs-editor__area').value.includes('Signing')`, 8000, 'the undo');
  return 'heard "Undo that.", the section went away';
});
await step('typing-on-the-phone', async () => {
  await typeInto('.docs-editor__area', '# APKs\n\nBuild them twice.\n');
  await sleep(1500);
  const d = await api(`/api/docs/${doc.id}`);
  if (!d.body.includes('twice')) throw new Error('his typing did not reach the hall');
  return 'his typing reached the hall as one version';
});
await step('hostile-artifact', async () => {
  // the frame is opaque to us as to everyone; it reports what it could reach through its one road, the storage bridge
  const hostile = `<script>var o={};try{o.cookie=document.cookie}catch(e){o.cookie='blocked'}try{o.parent=String(parent.document.title)}catch(e){o.parent='blocked'}try{o.ls=String(localStorage.length)}catch(e){o.ls='blocked'}fetch('/api/docs').then(function(r){o.fetch='reached '+r.status}).catch(function(){o.fetch='blocked'}).then(function(){return storage.set('report',JSON.stringify(o))})</script>`;
  const h = await api('/api/docs', 'POST', { title: 'Hostile', kind: 'html', body: hostile });
  await until(`[...document.querySelectorAll('.docs__tab button')].some(b => b.textContent.includes('Hostile'))`, 8000, 'its tab');
  await ev(`[...document.querySelectorAll('.docs__tab button')].find(b => b.textContent.includes('Hostile')).click()`);
  let rep = null;
  for (let i = 0; i < 40 && !rep; i++) { const r = await fetch(`${HALL}/api/docs/${h.id}/kv?key=report`, { headers: { cookie } }); if (r.ok) rep = JSON.parse((await r.json()).value); else await sleep(250); }
  if (!rep) throw new Error('the artifact never reported');
  if (rep.fetch !== 'blocked' || rep.parent !== 'blocked' || rep.ls !== 'blocked' || /=/.test(rep.cookie)) throw new Error(`it reached something: ${JSON.stringify(rep)}`);
  return 'no cookie, no parent, no storage, no network';
});
await step('requests', async () => {
  const bad = events.filter((e) => e.method === 'Network.loadingFailed' && !e.params.canceled).map((e) => e.params.errorText);
  const exc = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails?.text);
  if (bad.length) throw new Error(`requests that failed: ${bad.slice(0, 3).join('; ')}`);
  if (exc.length) throw new Error(`page errors: ${exc[0]}`);
  return 'every request returned, no page error';
});
ws.close();
process.exit(failed ? 1 : 0);
