// fleet-board-fixture.mjs — an invented fleet for the Fleet board's pictures and proofs. Every machine, agent, task and
// repository in it is made up; none of it is anyone's.
//
//   node tests/fleet-board-fixture.mjs <dir>
//
// writes <dir>/home (fleet registry, operator file, claims), <dir>/rooms.json (YMIR_ROOM_FIXTURE: each machine's
// measurement), <dir>/panes.json (TELL_ALL_PANES_FIXTURE: each machine's herdr panes) and <dir>/hall.env (the whole
// environment of a test hall that reads them). Claim times are counted back from now, so write it again before a proof.
// The doors that read all this are Ymir's (bin/fleet/room.sh and tell-all.sh); this writes only what they read.
import fs from 'node:fs';
import path from 'node:path';

if (!process.argv[2]) { console.error('usage: node tests/fleet-board-fixture.mjs <dir>'); process.exit(2); }
const dir = path.resolve(process.argv[2]);
const home = path.join(dir, 'home');
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const json = (file, doc) => put(file, `${JSON.stringify(doc, null, 2)}\n`);

// the registry: four machines with a builder budget and a road. The road is never taken: the measurements are read
// from rooms.json, and a machine missing from it (hearth) is the one that does not answer.
const machine = (host, builders) => [host, { roles: ['dev'], user: 'u', tailnet: `${host}.example.test`, builders }];
json(path.join(home, 'hodd/data/fleet.json'), { hosts: Object.fromEntries([machine('anvil', 4), machine('forge', 2), machine('bellows', 4), machine('hearth', 2)]) });
put(path.join(home, 'hodd/identity/operator.yaml'), 'name: The keeper\nemail: keeper@example.test\n');

const room = (host, { cores, load, temp, avail, swap, gpus = [], agents }) => {
  const count = (kind) => agents.filter((a) => a.kind === kind).length;
  return {
    host, measured_at: new Date().toISOString(), cores, load: { '1m': load, '5m': load, '15m': load }, temp_c: temp,
    memory: { total_mb: 64000, available_mb: 640 * avail, available_pct: avail },
    swap: { total_mb: 16000, free_mb: 160 * (100 - swap), used_pct: swap },
    disk: { home: { free_gb: 420, used_pct: 58 } }, gpus,
    agents: { total: agents.length, by_kind: { cloudroom: count('cloudroom'), ymir: count('ymir'), other: count('other') }, list: agents },
  };
};
const thread = (pid, id) => ({ pid, harness: 'claude', kind: 'cloudroom', thread: id, cwd: 'checkout', rss_mb: 640 });
const worker = (pid, errand) => ({ pid, harness: 'pi', kind: 'ymir', thread: null, cwd: errand, rss_mb: 410 });
json(path.join(dir, 'rooms.json'), {
  anvil: room('anvil', { cores: 16, load: 3.1, temp: 61, avail: 62, swap: 4, gpus: [{ name: 'An invented GPU', use_pct: 22, mem_used_mb: 3100, mem_total_mb: 16384, temp_c: 48 }], agents: [thread(101, 'thr_orchard'), worker(102, 'mill-wheel')] }),
  forge: room('forge', { cores: 8, load: 14.2, temp: 93, avail: 7, swap: 71, agents: [thread(201, 'thr_lanterns'), worker(202, 'ferry-ropes'), worker(203, 'north-gate')] }),
  bellows: room('bellows', { cores: 12, load: 1.4, temp: 54, avail: 80, swap: 0, agents: [thread(301, 'thr_weir')] }),
});
// pane ids no real herdr session has, so that even a mistaken send finds nobody
json(path.join(dir, 'panes.json'), { anvil: ['x91:p1', 'x91:p2'], forge: ['x92:p1'], bellows: 'herdr is not installed', hearth: 'no answer' });

const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString().replace(/\.\d+Z$/, 'Z');
const claim = (slug, fields) => put(path.join(home, 'state/claims', `task_${slug}`, 'work'),
  `${Object.entries({ key: `task:${slug}`, role: 'work', ...fields }).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
claim('draw-the-orchard', { state: 'held', machine: 'anvil', agent: 'the smith', thread: 'thr_orchard', repo: 'example/orchard', branch: 'worker/orchard-map', task: 'Draw the orchard map', progress: 'two rows of forty drawn', pct: 40, heartbeat: ago(3), updated: ago(3) });
claim('dry-the-axle', { state: 'held', machine: 'forge', agent: 'the wright', errand: 'ferry-ropes', repo: 'example/mill', task: 'Grease the mill wheel', progress: 'waiting on the tests', pct: 70, waiting: 'the gates to go green', heartbeat: ago(11), updated: ago(11) });
claim('light-the-lanterns', { state: 'held', machine: 'bellows', agent: 'the lamplighter', thread: 'thr_weir', repo: 'example/lanterns', task: 'Light the lanterns along the long road', heartbeat: ago(300), updated: ago(300) });
claim('mend-the-gate', { state: 'done', machine: 'anvil', agent: 'the carpenter', repo: 'example/orchard', task: 'Mend the north gate', progress: 'hung and latched', pct: 100, pr: 'https://github.com/example/orchard/pull/7', finished: ago(95), updated: ago(95) });

const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
const hallEnv = {
  YMIR_HOME: home, YMIR_ROOM_FIXTURE: path.join(dir, 'rooms.json'), YMIR_ROOM_HOST: 'anvil',
  TELL_ALL_PANES_FIXTURE: path.join(dir, 'panes.json'), ROOM_CLI: '/bin/false',
  SESSION_SECRET: 'fleet-board-proof', LOCAL_OPERATOR: 'keeper@example.test',
  DB_PATH: path.join(dir, 'hall.db'), ENGINES_DIR: path.join(dir, 'engines'), PI_ENGINES_DIR: path.join(dir, 'pi'),
  HERMES_HOME_PRIMARY: path.join(dir, 'hermes'), HERMES_URL: 'http://127.0.0.1:9', HERMES_BIN: '/bin/false',
  BILSKIRNIR_DESK: 'orgo', BILSKIRNIR_BELL: '0', GROKBOT_NO_SCHEDULER: '1',
};
put(path.join(dir, 'hall.env'), Object.entries(hallEnv).map(([k, v]) => `export ${k}=${q(v)}\n`).join(''));
for (const d of ['engines', 'pi', 'hermes']) fs.mkdirSync(path.join(dir, d), { recursive: true });
console.log(`invented fleet at ${dir}`);
