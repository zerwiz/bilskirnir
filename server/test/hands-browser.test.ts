import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, type Hall } from './hall-under-test.js';

// The browser hand (plan 259 track D, item 1). A stand-in agent-browser writes down every call and answers in its JSON;
// HANDS_REAL_AGENT_BROWSER=<path> also drives the real one against a page served on loopback.
async function tool(hall: Hall, name: string, args: object) {
  const token = crypto.createHmac('sha256', 'test-secret').update('mcp:primary').digest('hex');
  const r = await fetch(`${hall.url}/mcp/primary`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const j: any = await r.json();
  return String(j.result?.content?.[0]?.text ?? JSON.stringify(j));
}

/** A stand-in agent-browser: `get url` answers what the file `url` holds (the last open, unless a test moves it). */
function fake(dir: string) {
  const log = path.join(dir, 'ab.log'), url = path.join(dir, 'ab.url');
  const file = path.join(dir, 'agent-browser');
  fs.writeFileSync(file, `#!/usr/bin/env bash
echo "$*" >> ${JSON.stringify(log)}
args=("$@"); i=0; while [ "\${args[$i]}" != "--json" ]; do i=$((i+1)); done; cmd="\${args[$((i+1))]}"; arg="\${args[$((i+2))]}"
case "$cmd" in
  open) echo "$arg" > ${JSON.stringify(url)}; echo '{"success":true,"data":{"url":"'"$arg"'"},"error":null}' ;;
  get) if [ "$arg" = url ]; then echo '{"success":true,"data":{"url":"'"$(cat ${JSON.stringify(url)} 2>/dev/null)"'"},"error":null}'; else echo '{"success":true,"data":{"title":"A page"},"error":null}'; fi ;;
  screenshot) printf 'PNG' > "$arg"; echo '{"success":true,"data":{"path":"'"$arg"'"},"error":null}' ;;
  snapshot) echo '{"success":true,"data":{"snapshot":"- link \\"Row 10\\" [ref=e2]"},"error":null}' ;;
  click) [ "$arg" = "@bad" ] && { echo '{"success":false,"data":null,"error":"no element @bad"}'; exit 1; }; echo '{"success":true,"data":{},"error":null}' ;;
  *) echo '{"success":true,"data":{},"error":null}' ;;
esac
`, { mode: 0o755 });
  return { file, log: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : ''), moveTo: (u: string) => fs.writeFileSync(url, u) };
}

async function approve(hall: Hall, botId: string, decision: 'allow' | 'deny') {
  for (let i = 0; i < 100; i++) {
    const card = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.map((r: any) => r.body).filter((b: any) => b.card === 'approval' && b.status === 'pending').pop();
    if (card) { assert.equal(card.once, true, 'the signed-in card offers no "always"'); return hall.call('POST', `/api/approvals/${card.approvalId}`, { decision }); }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('no approval card');
}

test('one step per call, a picture for Preview, a clean browser per agent, only http(s)', async () => {
  const dir = ground();
  const ab = fake(dir);
  const hall = await raise({ BILSKIRNIR_AGENT_BROWSER: ab.file }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'chrome://settings', 'not a url']) {
      assert.match(await tool(hall, 'browser', { action: 'open', url: bad }), /Only http and https|full address/, bad);
    }
    assert.match(await tool(hall, 'browser', { action: 'click', target: '--eval' }), /cannot start with/);
    assert.equal(ab.log(), '', 'nothing refused reached the browser');

    assert.match(await tool(hall, 'browser', { action: 'open', url: 'https://orchard.example/map' }), /Now at https:\/\/orchard\.example\/map — "A page"/);
    assert.match(ab.log(), new RegExp(`--session hall-${bot.id} --profile ${path.join(dir, 'hands', bot.id, 'browser-profile').replace(/[/.]/g, '\\$&')} --json open https://orchard.example/map`));
    assert.match(await tool(hall, 'browser', { action: 'snapshot' }), /Row 10.*ref=e2/);
    assert.match(await tool(hall, 'browser', { action: 'click', target: '@bad' }), /could not click: no element @bad/);

    const p = (await hall.call('GET', `/api/hands/preview?bot=${bot.id}`)).body;
    assert.equal(p.state, 'live'); assert.equal(p.url, 'https://orchard.example/map'); assert.equal(p.signedIn, false);
    assert.deepEqual(p.steps.map((s: any) => [s.action, s.ok]), [['open', true], ['snapshot', true], ['click', false]]);
    const shot = await hall.call('GET', p.shot);
    assert.equal(shot.status, 200); assert.equal(shot.text, 'PNG');
    // the browser's own profile is never shown through the file door
    assert.equal((await hall.call('GET', `/api/hands/file?bot=${bot.id}&path=${encodeURIComponent(path.join(dir, 'hands', bot.id, 'browser-profile/Default/Cookies'))}`)).body.state, 'refused');
    assert.doesNotMatch(ab.log(), /dashboard|stream|connect|--cdp|eval/);
  } finally { await hall.stop(); }
});

test('his signed-in browser: not set is said; one site at a time, by his own tap; leaving the site closes it', async () => {
  const dir = ground();
  const ab = fake(dir);
  let hall = await raise({ BILSKIRNIR_AGENT_BROWSER: ab.file }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.match(await tool(hall, 'browser', { action: 'open', url: 'https://mail.example/', signed_in: true }), /not set up for the hall/);
  } finally { await hall.stop(); }
  const profile = path.join(dir, 'his-profile');
  hall = await raise({ BILSKIRNIR_AGENT_BROWSER: ab.file, BILSKIRNIR_BROWSER_SIGNED_IN_PROFILE: profile }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const denied = tool(hall, 'browser', { action: 'open', url: 'https://mail.example/', signed_in: true });
    await approve(hall, bot.id, 'deny');
    assert.match(await denied, /did not allow his signed-in browser on mail\.example/);
    assert.doesNotMatch(ab.log(), /his-profile/, 'nothing opened with his profile');

    const allowed = tool(hall, 'browser', { action: 'open', url: 'https://mail.example/inbox', signed_in: true });
    await approve(hall, bot.id, 'allow');
    assert.match(await allowed, /his signed-in browser/);
    assert.match(ab.log(), new RegExp(`--session hall-${bot.id}-signed-in --profile ${profile.replace(/[/.]/g, '\\$&')} --json open https://mail.example/inbox`));
    assert.deepEqual((await hall.call('GET', `/api/hands/preview?bot=${bot.id}`)).body.signedInOn, ['mail.example']);

    // the same site again: no second card
    assert.match(await tool(hall, 'browser', { action: 'open', url: 'https://mail.example/sent', signed_in: true }), /his signed-in browser/);
    // a click that lands on another site closes the signed-in browser
    ab.moveTo('https://elsewhere.example/');
    assert.match(await tool(hall, 'browser', { action: 'click', target: '@e9' }), /left the sites he allowed .*elsewhere\.example.*closed/);
    assert.match(ab.log().trim().split('\n').pop()!, /-signed-in .* close$/);

    assert.equal((await hall.call('DELETE', `/api/hands/grants/${bot.id}/browser-signed-in/mail.example`)).body.ok, true);
    assert.deepEqual((await hall.call('GET', `/api/hands/preview?bot=${bot.id}`)).body.signedInOn, []);
  } finally { await hall.stop(); }
});

test('the real agent-browser opens a page on loopback, reads it and draws it', { skip: !process.env.HANDS_REAL_AGENT_BROWSER && 'HANDS_REAL_AGENT_BROWSER is not set' }, async () => {
  const site = http.createServer((_q, res) => { res.setHeader('content-type', 'text/html'); res.end('<title>The orchard map</title><h1>The orchard map</h1><a href="#r10">Row 10</a>'); });
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(site.address() as any).port}/`;
  const dir = ground();
  const hall = await raise({ BILSKIRNIR_AGENT_BROWSER: process.env.HANDS_REAL_AGENT_BROWSER!, BILSKIRNIR_BROWSER_EXECUTABLE: process.env.HANDS_BROWSER_EXECUTABLE ?? '/usr/bin/chromium' }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.match(await tool(hall, 'browser', { action: 'open', url }), /The orchard map/);
    assert.match(await tool(hall, 'browser', { action: 'snapshot' }), /Row 10/);
    const p = (await hall.call('GET', `/api/hands/preview?bot=${bot.id}`)).body;
    const png = await fetch(`${hall.url}${p.shot}`, { headers: { cookie: (await fetch(`${hall.url}/api/auth/me`)).headers.get('set-cookie')!.split(';')[0] } });
    assert.equal(png.headers.get('content-type'), 'image/png');
    assert.ok((await png.arrayBuffer()).byteLength > 1000);
    assert.match(await tool(hall, 'browser', { action: 'close' }), /closed/);
  } finally { await hall.stop(); site.close(); }
});
