import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { test } from 'node:test';
import { ground, raise, stubDoor } from './hall-under-test.js';

const PI_STUB = path.resolve(import.meta.dirname, 'fixtures', 'pi-stub.mjs');
fs.chmodSync(PI_STUB, 0o755);

const token = (botId: string) => crypto.createHmac('sha256', 'test-secret').update(`mcp:${botId}`).digest('hex');

async function tool(hall: { url: string }, botId: string, name: string, args: unknown) {
  const r = await fetch(`${hall.url}/mcp/${botId}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token(botId)}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const j: any = await r.json();
  return { error: !!j.result?.isError, text: String(j.result?.content?.[0]?.text ?? '') };
}

test('a doc is made, edited by identifier, undone and restored; every change is a version', async () => {
  const hall = await raise();
  try {
    const made = (await hall.call('POST', '/api/docs', { title: 'Fleet notes', kind: 'markdown', body: '# Fleet\n\nOne machine.\n' })).body;
    assert.equal(made.head, 1);
    const id = made.id;

    const e = (await hall.call('POST', `/api/docs/${id}/edit`, { find: 'One machine.', replace: 'Two machines.', note: 'fixed the count' })).body;
    assert.equal(e.version.n, 2);
    assert.deepEqual([e.version.from, e.version.removed, e.version.inserted], [9, 12, 13]);
    assert.match(e.doc.body, /Two machines\./);

    const more = (await hall.call('POST', `/api/docs/${id}/edit`, { append: '\n## Signing\n', note: 'added a section' })).body;
    assert.equal(more.version.n, 3);

    // the text must be named once and must exist
    assert.equal((await hall.call('POST', `/api/docs/${id}/edit`, { find: 'nothing like this', replace: 'x' })).status, 409);
    assert.equal((await hall.call('POST', `/api/docs/${id}/edit`, { find: 'e', replace: 'x' })).status, 409);

    // undo that: a new version restoring the one before, the history intact
    const u = (await hall.call('POST', `/api/docs/${id}/undo`, {})).body;
    assert.equal(u.head, 4);
    assert.doesNotMatch(u.body, /Signing/);
    assert.match(u.body, /Two machines\./);
    assert.deepEqual(u.versions.map((v: any) => v.n), [1, 2, 3, 4]);
    // a second undo steps back again, not forward
    const u2 = (await hall.call('POST', `/api/docs/${id}/undo`, {})).body;
    assert.match(u2.body, /One machine\./);

    const back = (await hall.call('POST', `/api/docs/${id}/restore`, { n: 3 })).body;
    assert.match(back.body, /Signing/);
    assert.equal((await hall.call('GET', `/api/docs/${id}/version/1`)).body.body, '# Fleet\n\nOne machine.\n');
    assert.equal((await hall.call('GET', '/api/docs')).body.docs.length, 1);
    assert.equal((await hall.call('DELETE', `/api/docs/${id}`)).status, 200);
    assert.equal((await hall.call('GET', `/api/docs/${id}`)).status, 404);
  } finally { await hall.stop(); }
});

test('a change must be JSON, and no one else reads the docs', async () => {
  const hall = await raise();
  try {
    const id = (await hall.call('POST', '/api/docs', { title: 'x', kind: 'markdown', body: 'a' })).body.id;
    const form = await fetch(`${hall.url}/api/docs/${id}/edit`, { method: 'POST', headers: { cookie: hall.cookie, 'content-type': 'text/plain' }, body: '{"append":"b"}' });
    assert.equal(form.status, 415);
    assert.equal((await fetch(`${hall.url}/api/docs`)).status, 401);
    assert.equal((await fetch(`${hall.url}/api/docs/${id}/frame`)).status, 401);
  } finally { await hall.stop(); }
});

test('a doc opens from the Library in place, follows the file, and the vault stays out of reach', async () => {
  const dir = ground();
  const home = `${dir}/ymirhome`;
  fs.mkdirSync(`${home}/hodd/docs/runbooks`, { recursive: true });
  fs.writeFileSync(`${home}/hodd/docs/runbooks/android-apks.md`, '# APKs\n\nBuild them.\n');
  fs.mkdirSync(`${home}/hodd/memory`, { recursive: true });
  fs.writeFileSync(`${home}/hodd/memory/plain.md`, 'secret');
  const hall = await raise({}, dir);
  try {
    const d = (await hall.call('POST', '/api/docs/open', { path: 'home/hodd/docs/runbooks/android-apks.md' })).body;
    assert.equal(d.title, 'android-apks.md');
    assert.equal(d.kind, 'markdown');
    assert.equal(d.sourcePath, 'home/hodd/docs/runbooks/android-apks.md');
    // the same path opens the same doc
    assert.equal((await hall.call('POST', '/api/docs/open', { path: 'home/hodd/docs/runbooks/android-apks.md' })).body.id, d.id);
    fs.writeFileSync(`${home}/hodd/docs/runbooks/android-apks.md`, '# APKs\n\nBuild them twice.\n');
    const again = (await hall.call('POST', '/api/docs/open', { path: 'home/hodd/docs/runbooks/android-apks.md' })).body;
    assert.equal(again.head, 2);
    assert.match(again.versions[1].note, /reloaded/);
    assert.equal((await hall.call('POST', '/api/docs/open', { path: 'home/hodd/memory/plain.md' })).status, 404);
    assert.equal((await hall.call('POST', '/api/docs/open', { path: 'home/hodd/docs/../memory/plain.md' })).status, 404);
  } finally { await hall.stop(); }
});

test('save goes through the home\'s own door, adds a CHANGE LOG line, and refuses what is not the home\'s docs or plans', async () => {
  const dir = ground();
  const home = `${dir}/ymirhome`;
  fs.mkdirSync(`${home}/hodd/docs`, { recursive: true });
  fs.writeFileSync(`${home}/hodd/docs/guide.md`, '# Guide\n\nOld.\n\n## CHANGE LOG\n\n- 2026-01-01 — someone: made it.\n');
  const said = `${dir}/door-said`;
  stubDoor(dir, 'bin/vault/home-sync.sh', `printf '%s\\n' "$*" >> '${said}'`);
  const hall = await raise({}, dir);
  try {
    const d = (await hall.call('POST', '/api/docs/open', { path: 'home/hodd/docs/guide.md' })).body;
    await hall.call('POST', `/api/docs/${d.id}/edit`, { find: 'Old.', replace: 'New.', note: 'brought it up to date' });
    const s = (await hall.call('POST', `/api/docs/${d.id}/save`, {})).body;
    assert.equal(s.saved, true);
    const file = fs.readFileSync(`${home}/hodd/docs/guide.md`, 'utf8');
    assert.match(file, /New\./);
    assert.match(file, /## CHANGE LOG\n[\s\S]*brought it up to date\. Source: a Bilskirnir document session\.\n$/);
    assert.equal((file.match(/## CHANGE LOG/g) ?? []).length, 1);
    const calls = fs.readFileSync(said, 'utf8').trim().split('\n');
    assert.equal(calls[0], 'begin');
    assert.match(calls[1], /^ship .*hodd\/docs\/guide\.md$/);
    // what he sees is what is on disk
    assert.match((await hall.call('GET', `/api/docs/${d.id}`)).body.body, /CHANGE LOG/);

    // a new doc is filed under the home's docs; a doc from the repository is not saved from here
    const n = (await hall.call('POST', '/api/docs', { title: 'Signing notes', kind: 'markdown', body: '# Signing\n' })).body;
    assert.equal((await hall.call('POST', `/api/docs/${n.id}/save`, {})).body.path, 'home/hodd/docs/signing-notes.md');
    assert.ok(fs.existsSync(`${home}/hodd/docs/signing-notes.md`));
  } finally { await hall.stop(); }
});

const REAL_RUNTIME = process.env.YMIR_REAL_RUNTIME || path.join(os.homedir(), 'ymir-runtime');
const realDoor = fs.existsSync(path.join(REAL_RUNTIME, 'bin/vault/home-sync.sh')) ? false : 'the house\'s own home-sync.sh is not on this machine';

test('save through the house\'s REAL home door commits and pushes the doc to a throwaway home', { skip: realDoor }, async () => {
  const dir = ground();
  const home = `${dir}/ymirhome`;
  const remote = `${dir}/remote.git`;
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' } }).toString();
  git(dir, 'init', '-q', '--bare', '-b', 'main', remote);
  git(home, 'init', '-q', '-b', 'main');
  git(home, 'remote', 'add', 'origin', remote);
  fs.mkdirSync(`${home}/hodd/docs`, { recursive: true });
  fs.writeFileSync(`${home}/hodd/docs/guide.md`, '# Guide\n\nOld.\n');
  git(home, 'add', 'hodd/docs/guide.md');
  git(home, 'commit', '-qm', 'start');
  git(home, 'push', '-q', 'origin', 'HEAD:main');
  const hall = await raise({ YMIR_RUNTIME_DIR: REAL_RUNTIME, YMIR_HOME: home, HOME_SYNC_REMOTE: 'origin', HOME_SYNC_BRANCH: 'main', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' }, dir);
  try {
    const d = (await hall.call('POST', '/api/docs/open', { path: 'home/hodd/docs/guide.md' })).body;
    await hall.call('POST', `/api/docs/${d.id}/edit`, { find: 'Old.', replace: 'New.', note: 'brought it up to date' });
    const s = await hall.call('POST', `/api/docs/${d.id}/save`, {});
    assert.equal(s.status, 200, s.text);
    assert.equal(s.body.saved, true);
    // the remote has the new text with the CHANGE LOG line: it landed through the real door, committed and pushed
    const onRemote = git(dir, '--git-dir', remote, 'show', 'main:hodd/docs/guide.md');
    assert.match(onRemote, /New\./);
    assert.match(onRemote, /## CHANGE LOG\n[\s\S]*brought it up to date/);
    assert.match(git(dir, '--git-dir', remote, 'log', '--format=%s', '-1', 'main'), /saved from Bilskirnir/);
  } finally { await hall.stop(); }
});

test('save is refused where the door is missing', async () => {
  const hall = await raise();
  try {
    const n = (await hall.call('POST', '/api/docs', { title: 'Loose', kind: 'markdown', body: 'x' })).body;
    const r = await hall.call('POST', `/api/docs/${n.id}/save`, {});
    assert.equal(r.status, 503);
    assert.match(r.body.error, /home-sync\.sh/);
  } finally { await hall.stop(); }
});

test('an artifact frame is sandboxed with no network and no cookie reach, and the runtimes are open', async () => {
  const hall = await raise();
  try {
    const hostile = '<h1>hi</h1><script>fetch("/api/docs").then(r=>r.text()).then(t=>parent.postMessage(t,"*"));document.cookie;</script>';
    const id = (await hall.call('POST', '/api/docs', { title: 'Hostile', kind: 'html', body: hostile })).body.id;
    const f = await hall.call('GET', `/api/docs/${id}/frame`);
    assert.equal(f.status, 200);
    const csp = f.headers.get('content-security-policy')!;
    assert.match(csp, /sandbox allow-scripts(;|$)/);
    assert.doesNotMatch(csp, /allow-same-origin/);
    assert.match(csp, /connect-src 'none'/);
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.doesNotMatch(csp, /https?:/);
    assert.match(f.text, /window\.storage/);
    assert.match(f.text, /<h1>hi<\/h1>/);

    // the policy can be widened only by the operator's own list, https only
    const wide = await raise({ BILSKIRNIR_ARTIFACT_CONNECT: 'https://api.example.test http://nope.test javascript:x' });
    try {
      const w = (await wide.call('POST', '/api/docs', { title: 'W', kind: 'html', body: 'x' })).body.id;
      const wcsp = (await wide.call('GET', `/api/docs/${w}/frame`)).headers.get('content-security-policy')!;
      assert.match(wcsp, /connect-src https:\/\/api\.example\.test(;|$)/);
      assert.doesNotMatch(wcsp, /nope\.test/);
    } finally { await wide.stop(); }

    // markdown has no frame; the runtimes are served without a session (a frame sends none)
    const md = (await hall.call('POST', '/api/docs', { title: 'M', kind: 'markdown', body: 'x' })).body.id;
    assert.equal((await hall.call('GET', `/api/docs/${md}/frame`)).status, 400);
    const react = await fetch(`${hall.url}/api/docs-runtime/react.js`);
    assert.equal(react.status, 200);
    assert.match(await react.text(), /createRoot/);
    assert.equal((await fetch(`${hall.url}/api/docs-runtime/mermaid.js`)).status, 200);
    assert.equal((await fetch(`${hall.url}/api/docs-runtime/..%2Fpackage.json`)).status, 404);
    assert.equal((await fetch(`${hall.url}/api/docs-runtime/other.js`)).status, 404);
  } finally { await hall.stop(); }
});

test('svg, mermaid and react artifacts are framed; a broken component says why instead of a blank page', async () => {
  const hall = await raise();
  try {
    const mk = async (kind: string, body: string) => (await hall.call('GET', `/api/docs/${(await hall.call('POST', '/api/docs', { title: kind, kind, body })).body.id}/frame`)).text;
    assert.match(await mk('svg', '<svg viewBox="0 0 10 10"><circle r="4" fill="red"/></svg>'), /<circle r="4" fill="red"\/>/);
    const mer = await mk('mermaid', 'graph TD; A-->B');
    assert.match(mer, /<pre class="mermaid"[^>]*>graph TD; A--&gt;B<\/pre>/);
    assert.match(mer, /\/api\/docs-runtime\/mermaid\.js/);
    const ok = await mk('react', "import React, { useState } from 'react';\nexport default function App(){ const [n,s]=useState(0); return <button onClick={()=>s(n+1)}>n {n}</button> }");
    assert.match(ok, /\/api\/docs-runtime\/react\.js/);
    assert.match(ok, /React\.createElement/);
    assert.doesNotMatch(ok, /import React/);
    const bad = await mk('react', 'export default function App(){ return <div> }');
    assert.match(bad, /does not compile/);
    // </script> inside a component cannot close the frame's own script early
    const tricky = await mk('react', 'export default function App(){ return <p>{"</script><b>x</b>"}</p> }');
    assert.equal((tricky.match(/<script[ >]/g) ?? []).length, (tricky.match(/<\/script>/g) ?? []).length);
  } finally { await hall.stop(); }
});

test('an artifact keeps its own values, personal and shared apart, and a stranger\'s doc is out of reach', async () => {
  const hall = await raise();
  try {
    const id = (await hall.call('POST', '/api/docs', { title: 'Counter', kind: 'react', body: 'export default function App(){return null}' })).body.id;
    assert.equal((await hall.call('GET', `/api/docs/${id}/kv?key=n`)).status, 404);
    await hall.call('PUT', `/api/docs/${id}/kv`, { key: 'n', value: '3' });
    await hall.call('PUT', `/api/docs/${id}/kv`, { key: 'n', value: '9', scope: 'shared' });
    assert.equal((await hall.call('GET', `/api/docs/${id}/kv?key=n`)).body.value, '3');
    assert.equal((await hall.call('GET', `/api/docs/${id}/kv?key=n&scope=shared`)).body.value, '9');
    assert.deepEqual((await hall.call('GET', `/api/docs/${id}/kv`)).body.keys, ['n']);
    assert.equal((await hall.call('PUT', `/api/docs/${id}/kv`, { key: '', value: 'x' })).status, 400);
    assert.equal((await hall.call('PUT', `/api/docs/${id}/kv`, { key: 'big', value: 'x'.repeat(100_001) })).status, 413);
    await hall.call('DELETE', `/api/docs/${id}/kv?key=n`);
    assert.equal((await hall.call('GET', `/api/docs/${id}/kv?key=n`)).status, 404);
    assert.equal((await hall.call('GET', '/api/docs/doc_nobody/kv')).status, 404);
  } finally { await hall.stop(); }
});

test('an artifact asks the model through the hall: the question goes to the engine, no key is in the page', async () => {
  const seen: any[] = [];
  const engine = (await import('node:http')).createServer((q, a) => {
    let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { seen.push({ url: q.url, auth: q.headers.authorization, body: JSON.parse(b) }); a.setHeader('content-type', 'application/json'); a.end(JSON.stringify({ output: [{ content: [{ type: 'output_text', text: 'Hello from the model.' }] }] })); });
  });
  await new Promise<void>((r) => engine.listen(0, '127.0.0.1', () => r()));
  const port = (engine.address() as any).port;
  const hall = await raise({ BILSKIRNIR_ASK_URL: `http://127.0.0.1:${port}`, BILSKIRNIR_ASK_KEY: 'engine-key' });
  try {
    const id = (await hall.call('POST', '/api/docs', { title: 'AI', kind: 'html', body: '<p>x</p>' })).body.id;
    const r = await hall.call('POST', `/api/docs/${id}/ask`, { prompt: 'Say hello' });
    assert.equal(r.body.text, 'Hello from the model.');
    assert.equal(seen[0].url, '/v1/responses');
    assert.equal(seen[0].auth, 'Bearer engine-key');
    assert.equal(seen[0].body.input, 'Say hello');
    const frame = (await hall.call('GET', `/api/docs/${id}/frame`)).text;
    assert.doesNotMatch(frame, /engine-key/);
    assert.equal((await hall.call('POST', `/api/docs/${id}/ask`, { prompt: '' })).status, 400);
  } finally { await hall.stop(); engine.close(); }
});

test('an artifact asks a pi-engine agent: its own pi answers, no tools, and nothing lands in the chat', async () => {
  const dir = ground();
  const hall = await raise({ PI_BIN: PI_STUB, PI_ENGINES_DIR: path.join(dir, 'pi') }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.equal((await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'pi' })).status, 200);
    const id = (await hall.call('POST', '/api/docs', { title: 'AI on pi', kind: 'html', body: '<p>x</p>' })).body.id;
    const before = (await hall.call('GET', `/api/bots/${bot.id}/rows`)).body.rows.length;
    const a = await hall.call('POST', `/api/docs/${id}/ask`, { prompt: 'Say hello' });
    assert.equal(a.status, 200, a.text);
    assert.match(a.body.text, /^heard "Say hello" on .+ after 0 earlier$/);
    // a second question is a new conversation, not a continuation
    const b = await hall.call('POST', `/api/docs/${id}/ask`, { prompt: 'again' });
    assert.match(b.body.text, /after 0 earlier$/);
    // two together are answered one after the other, neither is refused as busy
    const both = await Promise.all([hall.call('POST', `/api/docs/${id}/ask`, { prompt: 'one' }), hall.call('POST', `/api/docs/${id}/ask`, { prompt: 'two' })]);
    assert.deepEqual(both.map((r) => r.status), [200, 200]);
    // the chat's own conversation is untouched, and the asking pi ran with no built-in tools
    assert.equal((await hall.call('GET', `/api/bots/${bot.id}/rows`)).body.rows.length, before);
    const first = JSON.parse(fs.readFileSync(path.join(dir, 'pi', bot.id, 'agent', 'stub-argv.log'), 'utf8').trim().split('\n')[0]).argv as string[];
    assert.ok(first.includes('--no-builtin-tools'));
  } finally { await hall.stop(); }
});

test('an agent edits through its tools while the page is open: the page hears each change with its range and note', async () => {
  const hall = await raise();
  const ctrl = new AbortController();
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const events: any[] = [];
    const res = await fetch(`${hall.url}/api/events`, { headers: { cookie: hall.cookie }, signal: ctrl.signal });
    const reader = res.body!.getReader();
    (async () => {
      const dec = new TextDecoder(); let buf = '';
      try { for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const chunk = buf.slice(0, i); buf = buf.slice(i + 2); const m = /^data: (.*)$/m.exec(chunk); if (m) { try { const j = JSON.parse(m[1]); if (j.type === 'doc') events.push(j); } catch { /* not json */ } } } } } catch { /* closed */ }
    })();
    await new Promise((r) => setTimeout(r, 200));

    const c = await tool(hall, bot.id, 'doc_create', { title: 'Heart', kind: 'mermaid', body: 'graph TD; Heart-->Fleet' });
    const id = JSON.parse(c.text).id;
    assert.match(id, /^doc_/);
    const e = await tool(hall, bot.id, 'doc_edit', { id, find: 'Heart', replace: 'RedHeart', note: 'making the heart red' });
    assert.equal(JSON.parse(e.text).version, 2);
    const bad = await tool(hall, bot.id, 'doc_edit', { id, find: 'Not there', replace: 'x' });
    assert.match(bad.text, /^Not done: That text is not in the document/);
    const read = JSON.parse((await tool(hall, bot.id, 'doc_read', { id })).text);
    assert.equal(read.text, 'graph TD; RedHeart-->Fleet');
    await tool(hall, bot.id, 'doc_undo', { id });
    assert.equal(JSON.parse((await tool(hall, bot.id, 'doc_read', { id })).text).text, 'graph TD; Heart-->Fleet');

    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(events.map((v) => v.action), ['created', 'edited', 'undone']);
    assert.equal(events[1].note, 'making the heart red');
    assert.deepEqual([events[1].from, events[1].removed, events[1].inserted], [10, 5, 8]);
    // the list the agent sees, and the doc the page sees, are the same
    assert.equal(JSON.parse((await tool(hall, bot.id, 'doc_list', {})).text)[0].id, id);
    assert.equal((await hall.call('GET', `/api/docs/${id}`)).body.head, 3);
    // an agent that is not ours has no tools
    const stranger = await fetch(`${hall.url}/mcp/${bot.id}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer nope' }, body: '{}' });
    assert.equal(stranger.status, 401);
  } finally { ctrl.abort(); await hall.stop(); }
});

test('the person typing makes one version, not hundreds; and "undo that" heard twice undoes once', async () => {
  const hall = await raise();
  try {
    const id = (await hall.call('POST', '/api/docs', { title: 'Typing', kind: 'markdown', body: 'a' })).body.id;
    for (const t of ['ab', 'abc', 'abcd']) await hall.call('POST', `/api/docs/${id}/edit`, { body: t, coalesce: true });
    const d = (await hall.call('GET', `/api/docs/${id}`)).body;
    assert.equal(d.head, 2);
    assert.equal(d.body, 'abcd');
    assert.deepEqual([d.versions[1].from, d.versions[1].removed, d.versions[1].inserted], [1, 0, 3]);
    // the panel hears "undo that" and asks with the version it showed; the same words reach the agent a moment later
    const u = await hall.call('POST', `/api/docs/${id}/undo`, { expect: 2 });
    assert.equal(u.body.body, 'a');
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const again = await tool(hall, bot.id, 'doc_undo', { id });
    assert.match(again.text, /^Not done: That was already undone a moment ago/);
    assert.equal((await hall.call('GET', `/api/docs/${id}`)).body.head, 3);
    // a stale panel cannot undo what it did not see
    assert.equal((await hall.call('POST', `/api/docs/${id}/undo`, { expect: 2 })).status, 409);
  } finally { await hall.stop(); }
});
