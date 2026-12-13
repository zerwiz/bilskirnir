// plane-standin.mjs — a stand-in for the plane's API (track B's contract, /health and /api/v1), with invented rooms
// and threads, for the Rooms and Threads pictures and proofs. Every name and line in it is made up. It answers the
// reads the hall makes (rooms, a room, needs, threads, a thread, its events) and the writes (run, pause, resume,
// retry, archive, dismiss, pin, hide, stop, send), and changes its own state so a test sees each write land.
//
//   node tests/plane-standin.mjs <port> [token]     prints "plane stand-in on <url>" once it listens
import http from 'node:http';

const port = Number(process.argv[2] ?? 0);
const token = process.argv[3] ?? '';
const t0 = Date.now();
const iso = (minsAgo) => new Date(t0 - minsAgo * 60_000).toISOString();

let rooms, threads, seq;
const ev = (type, minsAgo, data, run_id = null) => ({ seq: ++seq, run_id, type, at: iso(minsAgo), data });

/** The invented rooms and threads as they start; POST /__reset puts them back, so each test begins on the same ground. */
function fresh() {
rooms = [
  { id: 'orchard-news', title: 'The orchard news', kind: 'agent', place: null, project: 'northwind', paused: false, pause_reason: false, stale: false,
    consecutive_failures: 0, open_threads: 0, running_threads: 1, last_success_at: iso(55), next_due_at: new Date(t0 + 35 * 60_000).toISOString(),
    schedule: { human: 'every hour at :20 (Etc/UTC)' }, seat: 'forge-one', prompt: 'Read the orchard feeds and write the morning page.\nKeep it under 300 words.',
    prompt_path: 'bilskirnir/rooms/orchard-news/prompt.md', model: 'invented-model-1', timeout: 900, writer_detail: { id: 'orchard-page', proofs: ['record_changed_during_run'] } },
  { id: 'lantern-check', title: 'The lantern check', kind: 'command', place: null, project: null, paused: false, pause_reason: false, stale: true,
    consecutive_failures: 2, open_threads: 1, running_threads: 0, last_success_at: null, next_due_at: new Date(t0 + 9 * 3600_000).toISOString(),
    schedule: { human: 'on the cron 40 2 * * * (Etc/UTC)' }, seat: 'forge-one', command: 'lantern-check --all' },
  { id: 'bell-tower', title: 'The bell tower', kind: 'command', place: null, project: null, paused: true, pause_reason: 'operator', stale: false,
    consecutive_failures: 0, open_threads: 0, running_threads: 0, last_success_at: iso(60 * 26), next_due_at: null, schedule: { human: 'every 20 minutes' }, seat: 'forge-one' },
];

seq = 100;
threads = [
  { id: 'thr_running', room_id: 'orchard-news', title: 'The orchard news', place: null, project: 'northwind', state: 'running', trigger: 'schedule', seat: 'forge-one',
    model: 'invented-model-1', purpose: 'Reading the third feed', progress: 0.4, updated_at: iso(0.2), activity: 'working', pinned: true, children: 0,
    events: [
      ev('run.started', 3, { summary: 'run 1 started', lane: 'agent' }, 'run_1'),
      ev('user.message', 3, { summary: 'Read the orchard feeds and write the morning page.', text: 'Read the orchard feeds and write the morning page.' }, 'run_1'),
      ev('agent.message', 2.5, { summary: 'I will read the three feeds first.', text: 'I will read the **three feeds** first, then write the page.' }, 'run_1'),
      ev('tool.call', 2, { tool: 'web_fetch', summary: 'https://feeds.example.test/orchard/1' }, 'run_1'),
      ev('tool.result', 1.8, { tool: 'web_fetch', summary: '12 items', text: '12 items\n- The east row is in bloom\n- A new lantern path opens' }, 'run_1'),
      ev('tool.call', 0.5, { tool: 'web_fetch', summary: 'https://feeds.example.test/orchard/3' }, 'run_1'),
    ],
    runs: [{ id: 'run_1', state: 'running', attempt: 1, started_at: iso(3), ended_at: null, lane: 'agent', harness: 'pi', model: 'invented-model-1', seat: 'forge-one', exit_code: null, outcome: null, tokens_in: 18234, tokens_out: 900 }] },
  { id: 'thr_open', room_id: 'lantern-check', title: 'The lantern check', place: null, project: null, state: 'open', trigger: 'schedule', seat: 'forge-one', reason: 'crash',
    verdict: { what: 'The run exited with code 1.', todo: 'Read its output below, fix the cause, then retry.' }, updated_at: iso(42), activity: 'needs_you', children: 0,
    events: [
      ev('run.started', 47, { summary: 'run 1 started', lane: 'command' }, 'run_2'),
      ev('tool.result', 47, { kind: 'command.output', summary: 'lantern-check: no lantern list yet', text: 'lantern-check: no lantern list yet: set LANTERN_LIST in the settings\n' }, 'run_2'),
      ev('verdict', 47, { verdict: 'failed', reason: 'crash', exit_code: 1, summary: 'verdict: failed (crash)' }, 'run_2'),
      ev('state.changed', 47, { kind: 'retry.scheduled', attempt: 2, in_s: 300, summary: 'retry.scheduled' }, 'run_2'),
      ev('run.started', 42, { summary: 'run 2 started', lane: 'command' }, 'run_3'),
      ev('tool.result', 42, { kind: 'command.output', summary: 'lantern-check: no lantern list yet', text: 'lantern-check: no lantern list yet: set LANTERN_LIST in the settings\n' }, 'run_3'),
      ev('verdict', 42, { verdict: 'failed', reason: 'crash', exit_code: 1, summary: 'verdict: failed (crash)' }, 'run_3'),
      ev('state.changed', 42, { state: 'open', reason: 'crash', summary: 'now open (crash)' }),
    ],
    runs: [
      { id: 'run_2', state: 'ended', attempt: 1, started_at: iso(47), ended_at: iso(46.99), lane: 'command', harness: 'command', exit_code: 1, outcome: 'crash' },
      { id: 'run_3', state: 'ended', attempt: 2, started_at: iso(42), ended_at: iso(41.99), lane: 'command', harness: 'command', exit_code: 1, outcome: 'crash' },
    ] },
  { id: 'thr_chat', room_id: null, title: 'Map the east row of the orchard', place: null, project: 'northwind', state: 'waiting', trigger: 'chat', seat: 'forge-one',
    purpose: 'Waiting for your answer', updated_at: iso(14), activity: 'needs_you', children: 1,
    events: [
      ev('user.message', 20, { text: 'Map the east row and list every tree that needs a lantern.' }),
      ev('agent.message', 16, { text: 'I mapped 41 trees. Nine need a lantern.\n\n| Row | Trees | Lanterns |\n|---|---|---|\n| East 1 | 21 | 5 |\n| East 2 | 20 | 4 |\n\nShall I order the nine lanterns?' }),
    ],
    runs: [{ id: 'run_4', state: 'ended', attempt: 1, started_at: iso(20), ended_at: iso(16), lane: 'agent', harness: 'pi', model: 'invented-model-1', exit_code: 0, outcome: 'success', tokens_in: 40211 }],
    tree: { parent: null, children: ['thr_child'] } },
  { id: 'thr_child', room_id: null, parent_id: 'thr_chat', title: 'Count the lanterns in the shed', place: null, project: 'northwind', state: 'done', trigger: 'chat', seat: 'forge-one',
    summary: 'Counted 14 lanterns in the shed; 3 are broken.', updated_at: iso(18), children: 0,
    events: [ev('agent.message', 18, { text: 'Counted 14 lanterns in the shed; 3 are broken.' })], runs: [] },
  ...Array.from({ length: 5 }, (_, i) => ({
    id: `thr_old${i}`, room_id: 'bell-tower', title: 'The bell tower', place: null, project: null, state: 'archived', trigger: 'schedule', seat: 'forge-one',
    summary: 'Rang the hour; the record changed.', updated_at: iso(60 * (27 + i * 3)), children: 0,
    events: [ev('run.started', 60 * (27 + i * 3), { summary: 'run 1 started', lane: 'command' }), ev('verdict', 60 * (27 + i * 3), { verdict: 'success', summary: 'verdict: success', exit_code: 0 })],
    runs: [{ id: `run_o${i}`, state: 'ended', attempt: 1, started_at: iso(60 * (27 + i * 3)), ended_at: iso(60 * (27 + i * 3) - 0.1), lane: 'command', harness: 'command', exit_code: 0, outcome: 'success' }],
  })),
  { id: 'thr_elsewhere', room_id: null, title: 'A thread of another place', place: 'Other Realm', project: 'elsewhere', state: 'open', trigger: 'chat', updated_at: iso(5), events: [], runs: [] },
];
}
fresh();

const actions = (t) => {
  const base = t.state === 'open' ? ['retry', 'dismiss', 'archive'] : t.state === 'waiting' ? ['archive'] : [];
  const controls = t.state === 'running' ? ['stop', 'interrupt', 'pause'] : t.state === 'waiting' ? ['stop', 'pause'] : t.state === 'paused' ? ['resume'] : [];
  const chat = t.trigger === 'chat' && t.state !== 'running' ? ['send'] : [];
  return [...base, ...controls, ...chat, t.pinned ? 'unpin' : 'pin', t.hidden ? 'unhide' : 'hide'];
};
const wire = (t) => {
  const { events, runs, tree, ...rest } = t;
  return { verdict: null, reason: null, summary: null, purpose: null, progress: null, pr: null, pinned: false, hidden: false, activity: null, ...rest,
    verdict: t.state === 'open' ? t.verdict ?? null : null };
};
const detail = (t) => ({
  ...wire(t), runs: t.runs ?? [], proofs: [], events: t.events ?? [], events_next: (t.events ?? []).at(-1)?.seq ?? 0, queue: [],
  tree: { parent: t.parent_id ? wire(threads.find((x) => x.id === t.parent_id)) : null, children: (t.tree?.children ?? []).map((id) => wire(threads.find((x) => x.id === id))) },
  actions: actions(t),
});
const needs = () => [
  ...threads.filter((t) => t.state === 'open' && !t.hidden).map((t) => ({ id: `n-${t.id}`, kind: 'open_thread', thread_id: t.id, room_id: t.room_id, place: t.place, sentence: `${t.title} is open: ${t.verdict?.what ?? t.reason}`, since: t.updated_at })),
  ...rooms.filter((r) => r.paused && r.pause_reason !== 'operator').map((r) => ({ id: `n-${r.id}`, kind: 'paused_room', thread_id: null, room_id: r.id, place: r.place, sentence: `The room ${r.title} is paused.`, since: iso(1) })),
];

// the running thread speaks a new line every few seconds, so a test sees the output follow the run
setInterval(() => {
  const t = threads.find((x) => x.id === 'thr_running');
  if (t?.state !== 'running') return;
  t.events.push(ev('agent.message', 0, { text: `Still reading: line ${seq}.`, summary: `Still reading: line ${seq}.` }, 'run_1'));
  t.updated_at = new Date().toISOString();
}, 4000).unref();

const send = (res, code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
const fail = (res, code, message) => send(res, code, { ok: false, error: { code: 'refused', message } });

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url ?? '/', 'http://x');
  if (u.pathname === '/health') return send(res, 200, { ok: true, version: 'stand-in' });
  if (u.pathname === '/__reset' && req.method === 'POST') { fresh(); return send(res, 200, { ok: true }); }
  if (token && req.headers.authorization !== `Bearer ${token}`) return fail(res, 401, 'no token');
  const p = u.pathname.replace(/^\/api\/v1/, '');
  let m;
  if (req.method === 'GET') {
    if (p === '/rooms') return send(res, 200, { rooms: rooms.map(({ prompt, prompt_path, model, timeout, writer_detail, command, ...r }) => r) });
    if ((m = p.match(/^\/rooms\/([^/]+)$/))) {
      const r = rooms.find((x) => x.id === m[1]);
      return r ? send(res, 200, { room: r, threads: threads.filter((t) => t.room_id === r.id).map(wire) }) : fail(res, 404, `There is no room named ${m[1]}.`);
    }
    if (p === '/needs') return send(res, 200, { needs: needs() });
    if (p === '/threads') {
      const q = (u.searchParams.get('q') ?? '').toLowerCase();
      const list = threads.filter((t) => !t.hidden).filter((t) => !q || `${t.title} ${t.purpose ?? ''} ${(t.events ?? []).map((e) => e.data.text ?? '').join(' ')}`.toLowerCase().includes(q));
      return send(res, 200, { threads: list.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(wire) });
    }
    if ((m = p.match(/^\/threads\/([^/]+)$/))) {
      const t = threads.find((x) => x.id === m[1]);
      return t ? send(res, 200, { thread: detail(t) }) : fail(res, 404, `There is no thread ${m[1]}.`);
    }
    if ((m = p.match(/^\/threads\/([^/]+)\/events$/))) {
      const t = threads.find((x) => x.id === m[1]);
      if (!t) return fail(res, 404, `There is no thread ${m[1]}.`);
      const after = Number(u.searchParams.get('after') ?? 0);
      const events = (t.events ?? []).filter((e) => e.seq > after);
      return send(res, 200, { events, next: events.at(-1)?.seq ?? after });
    }
    return fail(res, 404, 'no such route');
  }
  if (req.method === 'POST') {
    let body = {};
    try { body = JSON.parse(await new Promise((r) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => r(s || '{}')); })); } catch { /* empty */ }
    if ((m = p.match(/^\/rooms\/([^/]+)\/(run|pause|resume)$/))) {
      const r = rooms.find((x) => x.id === m[1]);
      if (!r) return fail(res, 404, `There is no room named ${m[1]}.`);
      if (m[2] === 'pause') { r.paused = true; r.pause_reason = 'operator'; return send(res, 200, { ok: true, message: `Room ${r.id} is off until you resume it.` }); }
      if (m[2] === 'resume') { r.paused = false; r.pause_reason = false; return send(res, 200, { ok: true, message: `Room ${r.id} is back on its schedule.` }); }
      if (r.running_threads > 0) return fail(res, 409, `Room ${r.id} already has a live thread.`);
      const id = `thr_new${++seq}`;
      threads.push({ id, room_id: r.id, title: r.title, place: r.place, project: r.project, state: 'running', trigger: 'manual', seat: r.seat, updated_at: new Date().toISOString(),
        events: [ev('run.started', 0, { summary: 'run 1 started', lane: r.kind })], runs: [{ id: `run_${seq}`, state: 'running', attempt: 1, started_at: new Date().toISOString(), ended_at: null, lane: r.kind, exit_code: null }] });
      r.running_threads += 1; r.open_threads += 1;
      return send(res, 200, { ok: true, message: `Started ${r.id} now, as thread ${id}.`, thread_id: id });
    }
    if ((m = p.match(/^\/threads\/([^/]+)\/([a-z]+)$/))) {
      const t = threads.find((x) => x.id === m[1]);
      if (!t) return fail(res, 404, `There is no thread ${m[1]}.`);
      const verb = m[2];
      const now = new Date().toISOString();
      const said = {
        retry: () => { t.state = 'running'; t.events.push(ev('run.started', 0, { summary: `run ${t.runs.length + 1} started`, lane: 'command' })); t.runs.push({ id: `run_${seq}`, state: 'running', attempt: t.runs.length + 1, started_at: now, ended_at: null, lane: 'command', exit_code: null }); return `Retrying thread ${t.id} as a new run.`; },
        archive: () => { t.state = 'archived'; t.summary = t.summary ?? 'Archived by hand.'; return `Archived thread ${t.id}.`; },
        dismiss: () => { t.state = 'archived'; return `Dismissed thread ${t.id}; it is archived, not a success.`; },
        pin: () => { t.pinned = true; return `Pinned thread ${t.id}.`; },
        unpin: () => { t.pinned = false; return `Unpinned thread ${t.id}.`; },
        hide: () => { t.hidden = true; return `Hid thread ${t.id}.`; },
        unhide: () => { t.hidden = false; return `Showed thread ${t.id}.`; },
        stop: () => { t.state = 'open'; t.reason = 'stopped'; t.verdict = { what: 'You stopped this run.', todo: 'Resume it, or archive it.' }; return `Stopped thread ${t.id}.`; },
        interrupt: () => `Interrupted the turn of thread ${t.id}.`,
        pause: () => { t.state = 'paused'; return `Paused thread ${t.id}.`; },
        resume: () => { t.state = 'running'; return `Resumed thread ${t.id}.`; },
        messages: () => { const text = String(body.text ?? '').trim(); if (!text) return null; t.events.push(ev('user.message', 0, { text, summary: text })); return `Sent to thread ${t.id}.`; },
      }[verb];
      if (!said) return fail(res, 404, 'no such verb');
      if (verb !== 'messages' && !actions(t).includes(verb)) return fail(res, 409, `Thread ${t.id} cannot ${verb} now.`);
      const message = said();
      if (!message) return fail(res, 400, 'The message is empty.');
      t.updated_at = now;
      return send(res, 200, { ok: true, message, thread_id: t.id });
    }
    return fail(res, 404, 'no such route');
  }
  fail(res, 405, 'no such method');
});
server.listen(port, '127.0.0.1', () => console.log(`plane stand-in on http://127.0.0.1:${server.address().port}`));
