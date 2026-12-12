import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import YAML from 'yaml';
import { raise, type Hall } from './hall-under-test.js';

const HOUSE = path.resolve(import.meta.dirname, '../../house');

/** One call through the gate, against a stand-in toolbox that writes down what reaches it. */
const DRIVER = `
import json, sys
sys.path.insert(0, sys.argv[1])
import hands_gate
name, args = sys.argv[2], json.loads(sys.argv[3])
sent = []
def post(tool, a):
    sent.append([tool, a])
    return 'NOT DONE. Call again with confirm=true.' if tool == 'bash' and not a.get('confirm') else 'done'
print(json.dumps({'said': hands_gate.run(name, args, post), 'sent': sent}))
`;
const call = (env: Record<string, string>, name: string, args: object) => new Promise<{ said: string; sent: [string, any][] }>((resolve, reject) => {
  execFile('python3', ['-c', DRIVER, HOUSE, name, JSON.stringify(args)], { env: { PATH: process.env.PATH!, ...env }, timeout: 30_000 },
    (e, out, err) => (e ? reject(new Error(err || e.message)) : resolve(JSON.parse(out))));
});

async function card(hall: Hall, botId: string, nth: number) {
  for (let i = 0; i < 100; i++) {
    const cards = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.filter((r: any) => r.body.card === 'approval');
    if (cards[nth]) return cards[nth].body;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('no card');
}

test('a calendar write waits for the tap; reading goes straight through', async () => {
  const hall = await raise();
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const env = { HQ_APPROVAL_URL: `${hall.url}/mcp/primary/approval`, HQ_APPROVAL_TOKEN: crypto.createHmac('sha256', 'test-secret').update('mcp:primary').digest('hex') };

    for (const [name, args] of [['read_calendar', {}], ['calendar_write', { dry_run: true }], ['gimle', { tool: 'list_cards' }]] as const) {
      assert.equal((await call(env, name, args)).sent.length, 1, name);
    }

    let done = false;
    const write = call(env, 'calendar_write', { action: 'create', title: 'Standup', when: 'friday 9' }).then((r) => { done = true; return r; });
    let c = await card(hall, bot.id, 0);
    assert.equal(c.once, true);
    assert.match(c.title, /use calendar write/);
    assert.match(c.detail, /Standup/);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(done, false, 'the write must wait for the tap');
    await hall.call('POST', `/api/approvals/${c.approvalId}`, { decision: 'allow' });
    assert.equal((await write).sent.length, 1);

    // the model's own confirm=true does not pass; a refusal sends nothing
    const refused = call(env, 'bash', { command: 'ls', confirm: true });
    c = await card(hall, bot.id, 1);
    await hall.call('POST', `/api/approvals/${c.approvalId}`, { decision: 'deny' });
    const no = await refused;
    assert.deepEqual(no.sent, []);
    assert.match(no.said, /did not approve/);

    // allowed: the toolbox's two steps are both taken, on the one tap
    const allowed = call(env, 'bash', { command: 'ls' });
    c = await card(hall, bot.id, 2);
    await hall.call('POST', `/api/approvals/${c.approvalId}`, { decision: 'allow' });
    assert.deepEqual((await allowed).sent.map(([, a]) => !!a.confirm), [false, true]);

    // unknown tools and look-alike names are writes; with no hall, nothing is done
    for (const [name, args] of [['a_new_tool', {}], ['mcp', { server: 'x', tool: 'create_list' }]] as const) {
      const r = await call({ ...env, HQ_APPROVAL_URL: 'http://127.0.0.1:9/mcp/primary/approval' }, name, args);
      assert.deepEqual(r.sent, [], name);
      assert.match(r.said, /could not be asked/);
    }
    const wrong = await call({ ...env, HQ_APPROVAL_TOKEN: 'wrong' }, 'remember', { note: 'x' });
    assert.deepEqual(wrong.sent, []);
  } finally { await hall.stop(); }
});

test('each managed agent is told where to ask, in its own room', async () => {
  const hall = await raise({ BILSKIRNIR_DEFAULT_ENGINE: 'hermes' }); // a Hermes home is what is judged here
  try {
    const made = (await hall.call('POST', '/api/bots', { name: 'Asker' })).body.bot;
    await hall.call('PATCH', `/api/bots/${made.id}`, { tools: ['web'] });
    const cfg = YAML.parse(fs.readFileSync(path.join(hall.dir, 'engines', made.id, 'config.yaml'), 'utf8'));
    assert.match(cfg.mcp_servers.house.env.HQ_APPROVAL_URL, new RegExp(`/mcp/${made.id}/approval$`));
    assert.equal(cfg.mcp_servers.house.timeout, 1800);
  } finally { await hall.stop(); }
});
