// calls-fixture.mjs — an invented home for the pictures and proofs of Your calls. Every plan, problem, decision and
// person in it is made up; none of it is anyone's.
//
//   node tests/calls-fixture.mjs
//
// makes a fresh directory of its own under the temp directory, prints its path, and writes there <dir>/home (masterplan, one plan, a problem register, two decisions, the operator file), <dir>/runtime (stand-ins
// for Ymir's doors: nothing is committed, nobody is told) and <dir>/hall.env (the whole environment of a test hall that
// reads them). The decisions door refuses D-0002 on purpose, so a door error can be seen on the page.
// resetFixture(<dir>) puts every call back to open. It takes only a directory this fixture made, and refuses any other
// path: the only thing ever deleted is <dir>/home inside such a directory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DOOR_ERROR = 'decision: the ledger is locked by another hand';

const PREFIX = 'calls-fixture-';
const STAMP = '.calls-fixture';

/** A new directory of the fixture's own, stamped, with every call open. */
export function makeFixture() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), PREFIX));
  fs.writeFileSync(path.join(dir, STAMP), '');
  write(dir);
  return dir;
}

/** `at` as a directory makeFixture made; throws for any other path. Nothing is written or deleted here. */
export function ownFixture(at) {
  const dir = path.resolve(at);
  const stat = (p) => fs.lstatSync(p, { throwIfNoEntry: false });
  const own = path.dirname(dir) === fs.realpathSync(os.tmpdir()) && path.basename(dir).startsWith(PREFIX)
    && stat(dir)?.isDirectory() && stat(dir).uid === (process.getuid?.() ?? stat(dir).uid) && stat(path.join(dir, STAMP))?.isFile();
  if (!own) throw new Error(`calls-fixture: ${dir} is not a directory this fixture made (run node tests/calls-fixture.mjs). Nothing was changed.`);
  return dir;
}

/** Put every call back to open in a directory makeFixture made. */
export function resetFixture(at) {
  const dir = ownFixture(at);
  fs.rmSync(path.join(dir, 'home'), { recursive: true, force: true });
  write(dir);
  return dir;
}

function write(dir) {
  const home = path.join(dir, 'home');
  const put = (file, body, mode) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body, mode ? { mode } : undefined); };

  put(path.join(home, 'hodd/identity/operator.yaml'), 'name: The keeper\nemail: keeper@example.test\n');
  put(path.join(home, 'hodd/docs/masterplan.md'), [
    '# Masterplan', '', '## Open calls', '',
    'call[1]{id,question,options,recommend,blocks,ref,from,machine,state,answer}:',
    '  "C-001","Paint the mill door blue or green?","Blue|Green","Green — it matches the shutters","the north door","","the invented list","","open",""',
    '', '## CHANGE LOG', '', '- **2026-01-01** — opened.', '',
  ].join('\n'));
  put(path.join(home, 'hodd/reports/problems/mill.md'), [
    '# Problems', '', 'row[1]{id,found,where,what,evidence,owner,state,plan,guard}:',
    '  "P-7","2026-01-02","anvil","The orchard gate squeaks: oil it or hang it anew?","listen","the Allfather","open","none","none"', '',
  ].join('\n'));
  put(path.join(home, 'svartalfaheim/realm/projects/orchard/plans/7-the-orchard.md'), [
    '# 7 - the orchard', 'Status: building', '', '## Questions for the Allfather', '',
    '1. Should the lantern by the weir burn all night? Recommended: no, only till dawn.', '',
  ].join('\n'));
  const asked = (id, question, recommend, why, blocks) =>
    put(path.join(home, 'state', `${id}.decision`), `${JSON.stringify({ event: 'asked', question, recommend, why, blocks })}\n`);
  asked('D-0001', 'What shall the new boat be called?', 'Heron', 'it wades well', ['ferry-ropes']);
  asked('D-0002', 'May the old well be filled in?', 'No, cover it', 'the water is still good', []);
  fs.mkdirSync(path.join(home, '.git'), { recursive: true });

  const door = (rel, body) => put(path.join(dir, 'runtime', rel), `#!/usr/bin/env bash\n${body}\n`, 0o755);
  door('bin/vault/home-sync.sh', 'exit 0');
  door('bin/voice/rodd-arm.sh', 'exit 0');
  door('bin/agents/decision.sh', [
    `if [ "$2" = D-0002 ]; then echo '${DOOR_ERROR}' >&2; exit 1; fi`,
    `printf '{"event":"answered"}\\n' >> "$YMIR_HOME/state/$2.decision"`,
  ].join('\n'));

  const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;
  const hallEnv = {
    YMIR_HOME: home, YMIR_RUNTIME_DIR: path.join(dir, 'runtime'),
    SESSION_SECRET: 'calls-proof', LOCAL_OPERATOR: 'keeper@example.test',
    DB_PATH: path.join(dir, 'hall.db'), ENGINES_DIR: path.join(dir, 'engines'), PI_ENGINES_DIR: path.join(dir, 'pi'),
    HERMES_HOME_PRIMARY: path.join(dir, 'hermes'), HERMES_URL: 'http://127.0.0.1:9', HERMES_BIN: '/bin/false',
    BILSKIRNIR_DESK: 'orgo', BILSKIRNIR_BELL: '0', GROKBOT_NO_SCHEDULER: '1',
  };
  put(path.join(dir, 'hall.env'), Object.entries(hallEnv).map(([k, v]) => `export ${k}=${q(v)}\n`).join(''));
  for (const d of ['engines', 'pi', 'hermes']) fs.mkdirSync(path.join(dir, d), { recursive: true });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv.length > 2) { console.error('usage: node tests/calls-fixture.mjs  (it takes no path: it makes its own directory and prints it)'); process.exit(2); }
  console.log(makeFixture());
}
