import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { freePort, ground, raise, type Hall } from './hall-under-test.js';
import { gatewaysUnder } from '../src/engine-port.js';

/**
 * The primary bot runs on ONE engine: the gateway of its own Hermes home (data/engines/<agent>, as setup.sh seats it).
 *
 * The fault (2026-12-13): the hall's HERMES_URL named the default port, where the machine's own Hermes listens, while
 * the primary's home ran its gateway on another port. Her panel read her home's model; her chat was answered by the
 * other agent. Here both run, on fenced ground, with a stand-in Hermes (fixtures/hermes-stub.mjs), and:
 *  - the panel shows her home's model, and the status of her home's gateway
 *  - a message goes to her home's gateway, never to the one HERMES_URL names
 *  - choosing another model writes her home's config, reloads her home's gateway, and her next message answers on it
 *  - every gateway started on the ground is gone when the test ends
 */

const STUB = path.resolve(import.meta.dirname, 'fixtures', 'hermes-stub.mjs');
fs.chmodSync(STUB, 0o755);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isLinux = fs.existsSync('/proc/net/tcp');
const read = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };

async function until<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(200);
  }
}

/** A Hermes home with its own gateway (the stand-in) on `port`, started as start.sh starts the primary's. */
function gatewayHome(home: string, port: number, key: string, model: string) {
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, '.env'), `API_SERVER_ENABLED=true\nAPI_SERVER_KEY=${key}\nAPI_SERVER_PORT=${port}\nAPI_SERVER_HOST=127.0.0.1\n`);
  fs.writeFileSync(path.join(home, 'config.yaml'), `model:\n  default: ${model}\n  provider: custom\n  base_url: http://127.0.0.1:9/v1\n`);
  const child = spawn(process.execPath, [STUB, 'gateway', 'run', '--no-supervise'], { env: { ...process.env, HERMES_HOME: home }, stdio: 'ignore', detached: true });
  child.unref();
  return child;
}

test('the primary bot\'s panel, its model choice and its chat all go through its own home\'s gateway', { skip: !isLinux && 'reads /proc' }, async () => {
  const dir = ground();
  const nanna = path.join(dir, 'engines', 'nanna');       // her own home, under the hall's engines folder
  const machine = path.join(dir, 'machine-hermes');        // the machine's own Hermes, which HERMES_URL names
  const [herPort, machinePort, modelsPort] = await Promise.all([freePort(), freePort(), freePort()]);
  // a local model server the detector finds (llama.cpp's slot): it lists the model she is on and another
  const models = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ object: 'list', data: [{ id: 'home-model' }, { id: 'chosen-model' }] }));
  });
  await new Promise<void>((r) => models.listen(modelsPort, '127.0.0.1', () => r()));

  gatewayHome(nanna, herPort, 'her-key', 'home-model');
  gatewayHome(machine, machinePort, 'machine-key', 'machine-model');
  for (const p of [herPort, machinePort]) await until(`a gateway on ${p}`, async () => fetch(`http://127.0.0.1:${p}/health`).then((r) => r.ok).catch(() => false));
  const hits = (home: string) => read(path.join(home, 'stub-hits.log'));
  fs.rmSync(path.join(nanna, 'stub-hits.log'), { force: true });
  fs.rmSync(path.join(machine, 'stub-hits.log'), { force: true });

  let hall: Hall | null = null;
  try {
    hall = await raise({
      HERMES_BIN: STUB, HERMES_HOME_PRIMARY: nanna, HERMES_URL: `http://127.0.0.1:${machinePort}`,
      BILSKIRNIR_LOCAL_PORTS: `llamacpp:${modelsPort}`, BILSKIRNIR_MODELS_DIR: path.join(dir, 'models'),
    }, dir);
    const bots = (await hall.call('GET', '/api/bots')).body.bots;
    const primary = bots.find((b: any) => b.isPrimary);
    assert.ok(primary, 'the hall seats its first agent');

    // the panel: her home's model, from her home's gateway
    const shown = await until('her engine ready', async () => {
      const e = (await hall!.call('GET', `/api/bots/${primary.id}/engine`)).body.engine;
      return e?.status === 'ready' ? e : null;
    });
    assert.equal(shown.hermes.model, 'home-model', 'the panel reads her home');
    assert.equal(shown.model, 'home-model');
    assert.match(hits(nanna), /GET \/api\/model\/options/, 'the panel asked her home\'s gateway');
    assert.doesNotMatch(hits(machine), /\/api\/model\/options/, 'the panel never asked the machine\'s Hermes');

    // her chat goes through the same engine
    const rowsText = async () => (await hall!.call('GET', `/api/bots/${primary.id}/rows`)).text;
    await hall.call('POST', `/api/bots/${primary.id}/messages`, { text: 'who answers?' });
    await until('her answer', async () => /answered by the engine of nanna on home-model/.test(await rowsText()));
    assert.match(hits(nanna), /POST \/v1\/runs/, 'her message reached her home\'s gateway');
    assert.doesNotMatch(hits(machine), /\/v1\/runs/, 'the machine\'s Hermes never answered her');

    // choosing a model: her home's config changes, her home's gateway reloads, her next message answers on it
    const oldPid = JSON.parse(read(path.join(nanna, 'gateway.pid'))).pid;
    const chose = await hall.call('POST', `/api/bots/${primary.id}/model`, { providerId: 'llamacpp', model: 'chosen-model' });
    assert.equal(chose.status, 200, chose.text);
    assert.match(read(path.join(nanna, 'config.yaml')), /default: "?chosen-model"?/, 'the model is written to her home');
    assert.doesNotMatch(read(path.join(machine, 'config.yaml')), /chosen-model/, 'the machine\'s Hermes config is untouched');
    // the choice returns once her reloaded gateway answers: the panel never reads "not answering" after a save
    const newPid = JSON.parse(read(path.join(nanna, 'gateway.pid')) || '{}').pid;
    assert.ok(newPid && newPid !== oldPid, 'her gateway was reloaded');
    const right = (await hall.call('GET', `/api/bots/${primary.id}/engine`)).body.engine;
    assert.equal(right.status, 'ready', `right after the save her panel reads ready, not: ${right.status} ${right.error ?? ''}`);
    const after = await until('her engine ready on the new model', async () => {
      const e = (await hall!.call('GET', `/api/bots/${primary.id}/engine`)).body.engine;
      return e?.status === 'ready' && e.hermes?.model === 'chosen-model' ? e : null;
    });
    assert.equal(after.model, 'chosen-model');
    await hall.call('POST', `/api/bots/${primary.id}/messages`, { text: 'and now?' });
    await until('her answer on the chosen model', async () => /answered by the engine of nanna on chosen-model/.test(await rowsText()));
    assert.doesNotMatch(hits(machine), /\/v1\/runs/, 'the machine\'s Hermes never answered her');
  } finally {
    await hall?.stop();
    await new Promise((r) => models.close(r));
  }
  assert.deepEqual(gatewaysUnder(dir), [], 'no gateway outlives its test');
});
