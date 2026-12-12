import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, stubDoor, type Hall } from './hall-under-test.js';

/**
 * plan 259 §15.7, step 2: every provider through pi. The Engine panel lists the house's catalogue
 * (bin/model/catalog.sh); a model it lacks is refused; a model is chosen per agent and per conversation, and switched
 * inside one.
 */

const STUB = path.resolve(import.meta.dirname, 'fixtures', 'pi-stub.mjs');
fs.chmodSync(STUB, 0o755);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CATALOG = `cat <<'EOF'
catalog[3]{provider,model,context,max_out}:
  "opencode-go","deepseek-v4.1-flash","1M","64K"
  "anthropic","claude-haiku-4-5","200K","64K"
  "llama-swap","qwen3.6-35b-a3b@iq3_s","128K","32K"
EOF`;

async function answer(hall: Hall, botId: string, text: string): Promise<string> {
  const n = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.length;
  await hall.call('POST', `/api/bots/${botId}/messages`, { text });
  for (let i = 0; i < 450; i++) {
    const rows = (await hall.call('GET', `/api/bots/${botId}/rows`)).body.rows.slice(n);
    const last = rows.filter((r: any) => (r.body.type === 'message' && r.body.role === 'assistant' && !r.body.streaming) || r.body.type === 'notice').pop();
    const live = (await hall.call('GET', '/api/bots')).body.live?.[botId];
    if (last && !live?.isRunning) return last.body.type === 'notice' ? `NOTICE ${last.body.text}` : last.body.text;
    await sleep(100);
  }
  throw new Error(`no answer to "${text}"`);
}

test('the catalogue is the list; a model it lacks is refused; per agent, per conversation, and switched inside one', async () => {
  const dir = ground();
  stubDoor(dir, 'bin/model/catalog.sh', CATALOG);
  const hall = await raise({ PI_BIN: STUB, PI_ENGINES_DIR: path.join(dir, 'pi') }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'pi' });

    const cat = (await hall.call('GET', '/api/models/pi')).body.catalogue;
    assert.equal(cat.state, 'live');
    assert.deepEqual(cat.providers.map((p: any) => [p.id, p.local, p.models.length]), [['opencode-go', false, 1], ['anthropic', false, 1], ['llama-swap', true, 1]]);

    // the model law: refused when the catalogue lacks it, by provider or by model, and badly named is refused
    let r = await hall.call('PUT', `/api/bots/${bot.id}/pi-model`, { model: 'openai/gpt-9' });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /no provider "openai"/);
    r = await hall.call('PUT', `/api/bots/${bot.id}/pi-model`, { model: 'anthropic/claude-opus-99' });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /does not list anthropic\/claude-opus-99/);
    assert.equal((await hall.call('PUT', `/api/bots/${bot.id}/pi-model`, { model: 'no-slash' })).status, 400);

    // the agent's own model
    r = await hall.call('PUT', `/api/bots/${bot.id}/pi-model`, { model: 'opencode-go/deepseek-v4.1-flash' });
    assert.equal(r.status, 200, r.text);
    let b = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.equal(b.engine, 'pi');
    assert.equal(b.piModel, 'opencode-go/deepseek-v4.1-flash');
    assert.equal(b.conversationModel, null);
    assert.match(await answer(hall, bot.id, 'one'), /on opencode-go\/deepseek-v4\.1-flash/);
    const pid = (await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine.pi.pid;

    // switched inside the conversation: the same pi, another provider
    assert.equal((await hall.call('PUT', `/api/conversations/${bot.id}/model`, { model: 'openai/gpt-9' })).status, 409);
    r = await hall.call('PUT', `/api/conversations/${bot.id}/model`, { model: 'anthropic/claude-haiku-4-5' });
    assert.equal(r.status, 200, r.text);
    assert.equal((await hall.call('GET', '/api/bots')).body.bots[0].conversationModel, 'anthropic/claude-haiku-4-5');
    const two = await answer(hall, bot.id, 'two');
    assert.match(two, /on anthropic\/claude-haiku-4-5 .* after 1 earlier/);
    assert.equal((await hall.call('GET', `/api/bots/${bot.id}/engine`)).body.engine.pi.pid, pid, 'the switch is made inside the running pi');

    // back to the agent's model, inside the same conversation
    await hall.call('PUT', `/api/conversations/${bot.id}/model`, { model: null });
    assert.match(await answer(hall, bot.id, 'three'), /on opencode-go\/deepseek-v4\.1-flash .* after 2 earlier/);

    // a conversation's choice is its own: a new conversation follows the agent's model
    await hall.call('PUT', `/api/conversations/${bot.id}/model`, { model: 'llama-swap/qwen3.6-35b-a3b@iq3_s' });
    await hall.call('POST', `/api/bots/${bot.id}/fresh`);
    b = (await hall.call('GET', '/api/bots')).body.bots[0];
    assert.equal(b.conversationModel, null);
    assert.match(await answer(hall, bot.id, 'fresh'), /on opencode-go\/deepseek-v4\.1-flash .* after 0 earlier/);

    // a model that left the catalogue is refused at the turn, in words, before pi is asked
    stubDoor(dir, 'bin/model/catalog.sh', CATALOG.replace(/.*deepseek.*\n/, '').replace('catalog[3]', 'catalog[2]'));
    await hall.call('GET', '/api/models/pi?fresh=1');
    assert.match(await answer(hall, bot.id, 'after the catalogue moved'), /^NOTICE .*no provider "opencode-go".*Engine panel/);

    // a Hermes agent's conversation model is not pi's to set
    await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'hermes' });
    assert.equal((await hall.call('PUT', `/api/conversations/${bot.id}/model`, { model: 'anthropic/claude-haiku-4-5' })).status, 409);
  } finally {
    await hall.stop();
  }
});

test('a catalogue that does not answer is down, and without the door it is not set; nothing is chosen blind', async () => {
  const dir = ground();
  stubDoor(dir, 'bin/model/catalog.sh', 'echo "pi: not found" >&2; exit 3');
  const hall = await raise({ PI_BIN: STUB, PI_ENGINES_DIR: path.join(dir, 'pi') }, dir);
  try {
    const bot = (await hall.call('GET', '/api/bots')).body.bots[0];
    const cat = (await hall.call('GET', '/api/models/pi')).body.catalogue;
    assert.equal(cat.state, 'down');
    assert.match(cat.why, /pi: not found/);
    const r = await hall.call('PUT', `/api/bots/${bot.id}/pi-model`, { model: 'anthropic/claude-haiku-4-5' });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /cannot be checked/);
    fs.rmSync(path.join(dir, 'runtime', 'bin', 'model', 'catalog.sh'));
    const none = (await hall.call('GET', '/api/models/pi?fresh=1')).body.catalogue;
    assert.equal(none.state, 'not set');
    assert.match(none.why, /bin\/model\/catalog\.sh/);
    // with no model chosen, the agent still runs on pi's own default
    await hall.call('POST', `/api/bots/${bot.id}/engine/switch`, { to: 'pi' });
    assert.match(await answer(hall, bot.id, 'hello'), /on stub\/default/);
  } finally {
    await hall.stop();
  }
});
