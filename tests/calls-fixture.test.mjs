// calls-fixture.test.mjs — the fixture of Your calls deletes only what it made. A file planted outside its own
// directory survives every run, and any other path is refused. Needs no hall and no browser.
//
//   node tests/calls-fixture.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

// Everything happens in a sandbox: its `tmp` is the temp directory, `outside` is not in it.
const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'calls-fixture-test-')));
const tmp = path.join(sandbox, 'tmp');
const outside = path.join(sandbox, 'outside');
const planted = path.join(outside, 'home/precious.txt');
fs.mkdirSync(tmp);
fs.mkdirSync(path.dirname(planted), { recursive: true });
fs.writeFileSync(planted, 'keep\n');
fs.writeFileSync(path.join(outside, '.calls-fixture'), ''); // a stamp alone does not make a directory the fixture's
process.env.TMPDIR = tmp;
process.on('exit', () => fs.rmSync(sandbox, { recursive: true, force: true }));

const { makeFixture, resetFixture } = await import('./calls-fixture.mjs');
const run = (script, ...args) => spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], { encoding: 'utf8', env: process.env });
const kept = () => assert.equal(fs.readFileSync(planted, 'utf8'), 'keep\n');

test('a run makes its own directory and reset puts its calls back', () => {
  const r = run('./calls-fixture.mjs');
  assert.equal(r.status, 0, r.stderr);
  const dir = r.stdout.trim();
  assert.equal(path.dirname(dir), tmp);
  const plan = path.join(dir, 'home/hodd/docs/masterplan.md');
  fs.writeFileSync(plan, 'answered');
  resetFixture(dir);
  assert.match(fs.readFileSync(plan, 'utf8'), /Paint the mill door/);
  assert.notEqual(makeFixture(), dir);
  kept();
});

test('any other path is refused and the planted file survives', () => {
  const link = path.join(tmp, 'calls-fixture-link');
  fs.symlinkSync(outside, link);
  const unstamped = path.join(tmp, 'calls-fixture-unstamped');
  fs.mkdirSync(path.join(unstamped, 'home'), { recursive: true });
  for (const at of [outside, sandbox, tmp, link, unstamped, `${tmp}/calls-fixture-x/../../outside`]) {
    assert.throws(() => resetFixture(at), /not a directory this fixture made/, at);
  }
  assert.ok(fs.existsSync(path.join(unstamped, 'home')));
  assert.equal(run('./calls-fixture.mjs', outside).status, 2);
  const screens = run('./calls-screens.mjs', 'http://127.0.0.1:9', outside);
  assert.equal(screens.status, 2, screens.stderr);
  assert.match(screens.stderr, /not a directory this fixture made/);
  kept();
});
