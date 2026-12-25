/**
 * Your calls on a home whose shelf is a symlink (`hodd -> private-hodd`, the 2026-12-17 re-layout). `git add` refuses a
 * path beyond a symbolic link, so an answer read through `hodd/…` must reach the home door spelled as git tracks it,
 * or every tap is written and never committed. The home here is a real git repository with a bare remote; the home
 * door is a stand-in that stages exactly the paths it is given, commits and pushes. Git hooks are off in this fenced
 * repository: no hook or guard of the machine running the tests has a word over an invented home. Everything in it is invented.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { tracked } from '../src/calls.js';
import { ground, raise, stubDoor, type Hall } from './hall-under-test.js';

const MASTER = 'hodd/docs/masterplan.md';
const TRACKED = 'private-hodd/docs/masterplan.md';
let hall: Hall;
let dir: string;
let home: string;
let remote: string;

// a worker's own git guard (YMIR_ERRAND_ID, YMIR_SMITH) speaks for its checkout, not for an invented home
const fenced = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(YMIR_ERRAND_ID|YMIR_SMITH|GIT_DIR|GIT_WORK_TREE)$/.test(k)));
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=t', '-c', 'user.email=t', '-c', 'init.defaultBranch=main', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: fenced });
const said = () => { try { return fs.readFileSync(path.join(dir, 'doors.log'), 'utf8'); } catch { return ''; } };

before(async () => {
  dir = ground();
  home = path.join(dir, 'ymirhome');
  remote = path.join(dir, 'home.git');
  const put = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
    fs.writeFileSync(path.join(home, file), text);
  };
  put('private-hodd/identity/operator.yaml', 'name: The keeper\nemail: operator@example.test\n');
  put(TRACKED, [
    '# Masterplan', '', '## Open calls', '',
    'call[1]{id,question,options,recommend,blocks,ref,from,machine,state,answer}:',
    '  "C-009","Leave the old tunnels or remove them?","Remove them|Leave them","Remove them","the audit","","the demo","","open",""', '',
    '## CHANGE LOG', '', '- **2026-01-01** — opened.', '',
  ].join('\n'));
  fs.symlinkSync('private-hodd', path.join(home, 'hodd'));
  git(dir, 'init', '-q', '--bare', remote);
  git(home, 'init', '-q');
  git(home, 'add', '--', '.');
  git(home, 'commit', '-q', '-m', 'the home');
  git(home, 'remote', 'add', 'origin', remote);
  git(home, 'push', '-q', 'origin', 'HEAD:main');

  const log = `echo "$(basename "$0") $*" >> "${path.join(dir, 'doors.log')}"`;
  // the home door's ship: stage the named paths, as they are given, commit them and push — nothing more clever
  stubDoor(dir, 'bin/vault/home-sync.sh', [
    log,
    'set -e',
    'unset YMIR_ERRAND_ID YMIR_SMITH; cd "$YMIR_HOME"',
    '[ "$1" = ship ] || exit 0',
    'shift; msg="$1"; shift',
    'g() { git -C "$YMIR_HOME" -c core.hooksPath=/dev/null -c user.name=t -c user.email=t "$@"; }',
    'g add -- "$@" || { echo "home-sync: git add failed: $*" >&2; exit 1; }',
    'g commit -q -m "$msg" -- "$@"',
    'g push -q origin HEAD:main',
  ].join('\n'));
  stubDoor(dir, 'bin/voice/rodd-arm.sh', log);
  hall = await raise({}, dir);
});
after(async () => { await hall?.stop(); });

test('the home refuses a path beyond its symlink: the fault this guards against', () => {
  assert.throws(() => git(home, 'add', '--', MASTER), /beyond a symbolic link/);
});

test('a home path is spelled as git tracks it, through the symlinked shelf or not', () => {
  assert.equal(tracked(MASTER, home), TRACKED);
  assert.equal(tracked(TRACKED, home), TRACKED);
  assert.equal(tracked('state/none-such/file.md', home), 'state/none-such/file.md', 'a missing directory keeps its spelling');
  assert.equal(tracked('../outside.md', home), '../outside.md', 'a path outside the home is not rewritten into it');
});

test('a tap through the symlinked shelf is committed and pushed to the home’s remote', async () => {
  const calls = (await hall.call('GET', '/api/calls')).body.calls as any[];
  assert.equal(calls.find((c) => c.id === 'C-009')?.source, MASTER, 'the list still reads it through hodd/');
  const r = await hall.call('POST', '/api/calls/answer', { id: 'C-009', answer: 'Remove them' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.body.written, [TRACKED]);
  assert.equal(r.body.shipped, true, r.body.shipNote);
  assert.equal(r.body.shipNote, 'Committed and pushed.');
  assert.match(said(), new RegExp(`home-sync\\.sh ship calls: C-009 answered from Bilskirnir ${TRACKED}`));
  assert.equal(git(home, 'status', '--porcelain', '--', TRACKED), '', 'nothing is left modified and unstaged');
  const pushed = git(remote, 'show', `main:${TRACKED}`);
  assert.match(pushed, /"C-009",.*"answered","Remove them"/);
  assert.match(pushed, /\[call:C-009\].*\*\*Remove them\*\*/);
});
