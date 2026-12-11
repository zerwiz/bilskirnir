import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, stubDoor, type Hall } from './hall-under-test.js';

/** Call one of the hall's own tools as the first agent does, through its MCP door. */
async function tool(hall: Hall, name: string, args: object) {
  const token = crypto.createHmac('sha256', 'test-secret').update('mcp:primary').digest('hex');
  const r = await fetch(`${hall.url}/mcp/primary`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  return (await r.json()) as any;
}

const rows = async (hall: Hall, botId: string) => (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows as any[];
const draftRow = async (hall: Hall, botId: string) => (await rows(hall, botId)).filter((r) => r.body.card === 'draft').pop();

/** A stand-in for Ymir's letters gate: it writes down the draft it was handed and answers as `desk.sh letter hand` does. */
function fakeGate(dir: string, answer = 'printf "letters: handed 20261212-x — shown to the operator for a yes or no\\n"') {
  const seen = path.join(dir, 'handed.txt');
  stubDoor(dir, 'bin/business/desk.sh', `[ "$1 $2 $4" = "letter hand bilskirnir" ] || { echo "wrong call: $*" >&2; exit 2; }\ncat "$3" > ${JSON.stringify(seen)}\n${answer}`);
  return seen;
}

test('a draft is shown as a block; his edit goes back as his words; nothing is sent', async () => {
  const dir = ground();
  fakeGate(dir);
  const hall = await raise({}, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const said = await tool(hall, 'draft_letter', { channel: 'post', to: 'the team channel', text: 'We ship on Friday.' });
    assert.match(JSON.stringify(said), /Nothing was sent/);
    const row = await draftRow(hall, bot.id);
    assert.equal(row.body.house, true);
    assert.equal(row.body.status, 'pending');

    const edit = await hall.call('POST', `/api/hands/drafts/${bot.id}/${row.seq}/edit`, { text: 'We ship on Monday.' });
    assert.equal(edit.status, 200);
    const after = await rows(hall, bot.id);
    const card = after.find((r) => r.seq === row.seq).body;
    assert.equal(card.status, 'edited');
    assert.equal(card.text, 'We ship on Monday.');
    const mine = after.filter((r) => r.body.type === 'message' && r.body.role === 'user').pop();
    assert.match(mine.body.text, /We ship on Monday\./);

    // a post is never handed to the letters gate
    const hand = await hall.call('POST', `/api/hands/drafts/${bot.id}/${row.seq}/hand`, {});
    assert.equal(hand.status, 400);
    assert.ok(!fs.existsSync(path.join(dir, 'handed.txt')));
  } finally { await hall.stop(); }
});

test('an email is handed to the letters gate with his edits, once; a bad letter is refused before the gate', async () => {
  const dir = ground();
  const seen = fakeGate(dir);
  const hall = await raise({}, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    await tool(hall, 'draft_letter', { channel: 'email', to: 'alex@example.com', subject: 'Seats', text: 'Hello Alex.' });
    const row = await draftRow(hall, bot.id);

    const noAddress = await hall.call('POST', `/api/hands/drafts/${bot.id}/${row.seq}/hand`, { to: 'Alex' });
    assert.equal(noAddress.status, 400);
    assert.ok(!fs.existsSync(seen), 'nothing reached the gate');

    const hand = await hall.call('POST', `/api/hands/drafts/${bot.id}/${row.seq}/hand`, { text: 'Hello Alex, three seats please.' });
    assert.equal(hand.status, 200, hand.text);
    assert.equal(fs.readFileSync(seen, 'utf8'), 'To: alex@example.com\nSubject: Seats\n\nHello Alex, three seats please.\n');
    const card = (await draftRow(hall, bot.id)).body;
    assert.equal(card.status, 'handed');
    assert.match(card.gate, /handed/);

    const again = await hall.call('POST', `/api/hands/drafts/${bot.id}/${row.seq}/hand`, {});
    assert.equal(again.status, 409);
  } finally { await hall.stop(); }
});

test('a gate that refuses leaves the draft open and says why', async () => {
  const dir = ground();
  fakeGate(dir, 'echo "business desk: nothing to do — no config/business.yaml"');
  const hall = await raise({}, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    await tool(hall, 'draft_letter', { channel: 'email', to: 'alex@example.com', subject: 'Seats', text: 'Hello.' });
    const row = await draftRow(hall, bot.id);
    const hand = await hall.call('POST', `/api/hands/drafts/${bot.id}/${row.seq}/hand`, {});
    assert.equal(hand.status, 502);
    const card = (await draftRow(hall, bot.id)).body;
    assert.equal(card.status, 'pending');
    assert.match(card.gate, /^Not handed: .*nothing to do/);
  } finally { await hall.stop(); }
});
