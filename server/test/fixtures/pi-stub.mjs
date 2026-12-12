#!/usr/bin/env node
// A stand-in for `pi --mode rpc` (plan 259 §15.7 tests): it speaks the RPC protocol, keeps its "conversation" in the
// session file it is given or makes, and writes every argv it was started with to $PI_STUB_LOG.
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
if (argv.includes('--version')) { console.log('0.0.0-stub'); process.exit(0); }
const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const log = process.env.PI_STUB_LOG || path.join(process.env.PI_CODING_AGENT_DIR || '.', 'stub-argv.log');
fs.appendFileSync(log, JSON.stringify({ pid: process.pid, argv }) + '\n');

const sessionFile = arg('--session') || path.join(arg('--session-dir') || '.', `stub-${process.pid}.jsonl`);
const said = () => { try { return fs.readFileSync(sessionFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const [prov0, model0] = (arg('--model') || 'stub/default').split('/');
let model = { provider: prov0, id: model0 };
let thinking = arg('--thinking') || 'medium';
let busy = false;
let aborted = false;

const out = (rec) => process.stdout.write(JSON.stringify(rec) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(message) {
  busy = true; aborted = false;
  out({ type: 'agent_start' });
  out({ type: 'turn_start' });
  const before = said().length;
  fs.appendFileSync(sessionFile, JSON.stringify({ role: 'user', text: message }) + '\n');
  out({ type: 'message_start', message: { role: 'assistant', content: [] } });
  out({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: '**Weighing the words**' } });
  if (/tool/.test(message)) {
    out({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'c1', name: 'bash' }], stopReason: 'toolUse' } });
    out({ type: 'tool_execution_start', toolCallId: 'c1', toolName: 'bash', args: { command: 'echo hi' } });
    await sleep(50);
    out({ type: 'tool_execution_end', toolCallId: 'c1', toolName: 'bash', result: { content: [{ type: 'text', text: 'hi\n' }] }, isError: false });
    out({ type: 'message_start', message: { role: 'assistant', content: [] } });
  }
  if (/slow/.test(message)) for (let i = 0; i < 100 && !aborted; i++) await sleep(50);
  if (/fail/.test(message)) {
    out({ type: 'message_end', message: { role: 'assistant', content: [], stopReason: 'error', errorMessage: 'the stub provider refused' } });
  } else {
    const reply = `heard "${message}" on ${model.provider}/${model.id} at ${thinking}, after ${before} earlier`;
    for (const piece of [reply.slice(0, 10), reply.slice(10)]) out({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: piece } });
    out({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: reply }], stopReason: aborted ? 'aborted' : 'stop' } });
  }
  out({ type: 'agent_end', messages: [] });
  out({ type: 'agent_settled', aborted });
  busy = false;
}

let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const cmd = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    const ok = (data) => out({ id: cmd.id, type: 'response', command: cmd.type, success: true, ...(data !== undefined ? { data } : {}) });
    switch (cmd.type) {
      case 'get_state': ok({ model: { provider: model.provider, id: model.id }, thinkingLevel: thinking, sessionFile, isStreaming: busy }); break;
      case 'prompt':
        if (busy) { out({ id: cmd.id, type: 'response', command: 'prompt', success: false, error: 'busy' }); break; }
        ok({ disposition: 'started' }); void run(String(cmd.message)); break;
      case 'set_model':
        if (cmd.provider === 'nowhere') { out({ id: cmd.id, type: 'response', command: 'set_model', success: false, error: `Model not found: ${cmd.provider}/${cmd.modelId}` }); break; }
        model = { provider: cmd.provider, id: cmd.modelId }; ok({ provider: model.provider, id: model.id }); break;
      case 'set_thinking_level': thinking = cmd.level; ok(); break;
      case 'abort': aborted = true; ok(); break;
      default: out({ id: cmd.id, type: 'response', command: cmd.type, success: false, error: `unknown command ${cmd.type}` });
    }
  }
});
process.stdin.on('end', () => process.exit(0));
