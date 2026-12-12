import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, stubDoor, type Hall } from './hall-under-test.js';

const ROSTER = `cat <<'EOF'
{"figures":[{"figure":"sindri","name":"Sindri","descriptor":"the smith","roles":["developer"],"crafts":["code"],"description":"","model":"m","harness":"pi"}],"projects":[{"id":"one","name":"One"}]}
EOF`;

const cards = async (hall: Hall, id: string) => (await hall.call('GET', `/api/bots/${id}/rows`)).body.rows.filter((r: any) => r.body.card === 'approval');
async function until<T>(what: () => Promise<T | undefined | false>): Promise<T> {
  for (let i = 0; i < 100; i++) { const v = await what(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('it never happened');
}

test('a figure is sent out only after the card is allowed, every time, by the one spawn road', async () => {
  const dir = ground();
  const spawned = path.join(dir, 'spawned');
  stubDoor(dir, 'bin/agents/figures.sh', ROSTER);
  stubDoor(dir, 'bin/agents/eindri-start.sh', `printf '%s\\n' "$@" >> '${spawned}'\necho 'eindri-start[1]{role,seat}:'; echo '  "sindri","w1:p9"'`);
  const hall = await raise({}, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const order = { botId: bot.id, figure: 'Sindri', task: 'fix the page; $(touch /nowhere)', project: 'one' };
    for (const bad of [{ figure: 'nobody' }, { task: '  ' }, { task: '--main do it' }, { project: 'two' }, { botId: 'bot_x' }]) {
      assert.equal((await hall.call('POST', '/api/figures/send', { ...order, ...bad })).status, 400, JSON.stringify(bad));
    }

    // refused: nothing starts
    assert.equal((await hall.call('POST', '/api/figures/send', order)).status, 200);
    let card = (await cards(hall, bot.id))[0].body;
    assert.equal(card.once, true);
    assert.match(card.title, /send Sindri out on one/);
    assert.match(card.detail, /\$\(touch \/nowhere\)/);
    assert.ok(!fs.existsSync(spawned));
    await hall.call('POST', `/api/approvals/${card.approvalId}`, { decision: 'deny' });

    // "always" counts once and is not remembered
    await hall.call('POST', '/api/figures/send', order);
    card = (await cards(hall, bot.id))[1].body;
    await hall.call('POST', `/api/approvals/${card.approvalId}`, { decision: 'always' });
    await until(async () => (await hall.call('GET', `/api/bots/${bot.id}/rows`)).body.rows.find((r: any) => r.body.type === 'notice' && /Sindri was sent out/.test(r.body.text) && /w1:p9/.test(r.body.text)));
    assert.deepEqual(fs.readFileSync(spawned, 'utf8').trim().split('\n'), [order.task, '--role', 'sindri', '--project', 'one']);
    assert.deepEqual((await hall.call('GET', '/api/policies')).body.policies, []);
    assert.equal((await cards(hall, bot.id))[1].body.status, 'allowed');
  } finally { await hall.stop(); }
});

test('with no roster door the page is told why', async () => {
  const hall = await raise();
  try {
    const r = await hall.call('GET', '/api/figures');
    assert.equal(r.status, 503);
    assert.match(r.body.error, /figures\.sh/);
  } finally { await hall.stop(); }
});

test('a model chosen on Send out reaches the spawn road on pi, and only a catalogued model', async () => {
  const dir = ground();
  const spawned = path.join(dir, 'spawned');
  stubDoor(dir, 'bin/agents/figures.sh', ROSTER);
  stubDoor(dir, 'bin/model/catalog.sh', `echo 'catalog[2]{provider,model,context,max_out}:'; echo '  "opencode-go","deepseek-v4.1-flash","1M","384K"'; echo '  "anthropic","claude-sonnet-5-5","1M","128K"'`);
  stubDoor(dir, 'bin/agents/eindri-start.sh', `printf '%s\\n' "$@" >> '${spawned}'\necho 'eindri-start[1]{role,seat}:'; echo '  "sindri","w1:p9"'`);
  const hall = await raise({}, dir);
  try {
    const roster = (await hall.call('GET', '/api/figures')).body;
    assert.deepEqual(roster.models, ['opencode-go/deepseek-v4.1-flash', 'anthropic/claude-sonnet-5-5']);
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const order = { botId: bot.id, figure: 'sindri', task: 'audit the house', project: 'one', model: 'opencode-go/deepseek-v4.1-flash' };
    assert.equal((await hall.call('POST', '/api/figures/send', { ...order, model: 'nowhere/none' })).status, 400);
    assert.equal((await hall.call('POST', '/api/figures/send', order)).status, 200);
    const card = (await cards(hall, bot.id))[0].body;
    assert.match(card.title, /send Sindri out on one with opencode-go\/deepseek-v4\.1-flash/);
    await hall.call('POST', `/api/approvals/${card.approvalId}`, { decision: 'allow' });
    await until(async () => fs.existsSync(spawned) && fs.readFileSync(spawned, 'utf8').includes('pi'));
    assert.deepEqual(fs.readFileSync(spawned, 'utf8').trim().split('\n'),
      [order.task, '--role', 'sindri', '--project', 'one', '--model', 'opencode-go/deepseek-v4.1-flash', '--kind', 'pi']);
  } finally { await hall.stop(); }
});
