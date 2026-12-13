#!/usr/bin/env node
// A stand-in for `hermes gateway run`: enough of a Hermes gateway for the hall's engine code, and no model.
//   HERMES_HOME=<home> hermes-stub.mjs gateway run --no-supervise
// It listens on 127.0.0.1:$API_SERVER_PORT (from <home>/.env, or STUB_PORT), takes only $API_SERVER_KEY (or STUB_KEY),
// writes <home>/gateway.pid as Hermes does, and logs every request it gets to <home>/stub-hits.log, so a test can prove
// who was (and was not) spoken to. It writes a few MCP lines to <home>/logs/agent.log and one skill, as Hermes would.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

if (process.argv[2] !== 'gateway') { process.stdout.write('hermes-stub 0.0.0\n'); process.exit(0); }
const home = process.env.HERMES_HOME;
if (!home) { console.error('no HERMES_HOME'); process.exit(2); }
const dotenv = {};
try {
  for (const l of fs.readFileSync(path.join(home, '.env'), 'utf8').split('\n')) { const m = /^([A-Z_]+)=(.*)$/.exec(l); if (m) dotenv[m[1]] = m[2]; }
} catch { /* a stranger's home has none */ }
const port = Number(process.env.STUB_PORT || dotenv.API_SERVER_PORT);
const key = process.env.STUB_KEY || dotenv.API_SERVER_KEY || '';
const hits = path.join(home, 'stub-hits.log');

fs.mkdirSync(path.join(home, 'logs'), { recursive: true });
fs.appendFileSync(path.join(home, 'logs', 'agent.log'), [
  "2026-01-01 00:00:00,000 INFO tools.mcp_tool: MCP server 'hq' (HTTP): registered 3 tool(s): mcp__hq__a, mcp__hq__b, mcp__hq__c",
  "2026-01-01 00:00:01,000 WARNING tools.mcp_tool: MCP server 'well' failed initial connection after 3 attempts, parking (state: connecting → parked): MCPError: the door at https://door.example.test/mcp?token=zzzSECRETzzz answered 530",
  '',
].join('\n'));
fs.mkdirSync(path.join(home, 'skills', 'research', 'arxiv'), { recursive: true });
fs.writeFileSync(path.join(home, 'skills', 'research', 'arxiv', 'SKILL.md'), '---\nname: arxiv\ndescription: find papers\n---\nbody\n');

/** The model its config.yaml names now (`model.default`), as a gateway reports it. */
const configModel = () => {
  try { return /^\s*default:\s*["']?([^"'\n]+)["']?\s*$/m.exec(fs.readFileSync(path.join(home, 'config.yaml'), 'utf8'))?.[1]?.trim() ?? null; } catch { return null; }
};
const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  fs.appendFileSync(hits, `${req.method} ${req.url}${body ? ` ${body.replace(/\s+/g, ' ')}` : ''}\n`);
  if (req.url === '/health') return send(res, 200, { status: 'ok', version: 'stub' });
  if ((req.headers.authorization ?? '') !== `Bearer ${key}`) return send(res, 401, { error: { message: 'Invalid gateway API key (API_SERVER_KEY)' } });
  if (req.url === '/v1/models') return send(res, 200, { object: 'list', data: [{ id: 'stub-model' }] });
  if (req.url === '/api/model/options') return send(res, 200, { model: configModel() ?? 'stub-model', provider: 'custom', providers: [] });
  if (req.url === '/v1/toolsets') return send(res, 200, { object: 'list', data: [{ name: 'web', enabled: true, tools: ['web_search', 'web_extract'] }, { name: 'tts', enabled: false, tools: ['tts'] }] });
  if (req.url === '/v1/skills') return send(res, 500, { error: 'Failed to enumerate skills' });
  // a run answers with one line naming who answered and on which model (its config.yaml as it is now), so a test can
  // prove which engine a chat went through
  if (req.method === 'POST' && req.url === '/v1/runs') return send(res, 200, { run_id: `run-${Date.now()}` });
  if (req.method === 'GET' && /^\/v1\/runs\/[^/]+\/events$/.test(req.url)) {
    const model = configModel() ?? 'none';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(`event: run.completed\ndata: ${JSON.stringify({ event: 'run.completed', output: `answered by the engine of ${path.basename(home)} on ${model}` })}\n\n`);
    return;
  }
  return send(res, 500, { error: { message: 'the stand-in runs no model' } });
});
server.listen(port, '127.0.0.1', () => {
  fs.writeFileSync(path.join(home, 'gateway.pid'), JSON.stringify({ pid: process.pid, kind: 'hermes-gateway', hermes_home: home }));
});
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
