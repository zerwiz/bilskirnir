import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, stubDoor } from './hall-under-test.js';

const HOUSE = path.resolve(import.meta.dirname, '../../house/house.py');

test('the home’s to-do shows from the board, or from the home’s list where there is none, and nothing is stored', async () => {
  const dir = ground();
  stubDoor(dir, 'bin/records/todo.sh', `echo '{"cards":[{"card":3,"title":"on the board","state":"Today","due":null},{"card":2,"title":"old","state":"Done"}]}'`);
  const hall = await raise({}, dir);
  try {
    const board = (await hall.call('GET', '/api/todos')).body;
    assert.equal(board.source, 'board');
    assert.deepEqual(board.todos.map((t: any) => t.title), ['on the board']);

    stubDoor(dir, 'bin/records/todo.sh', 'echo "todo: no board is configured on this seat"');
    const list = path.join(dir, 'ymirhome', 'life', 'personal', 'me');
    fs.mkdirSync(list, { recursive: true });
    fs.writeFileSync(path.join(list, 'todo.md'), '# To-do\n## Added in voice\n- [ ] said aloud\n- [x] done already\n');
    const file = (await hall.call('GET', '/api/todos')).body;
    assert.equal(file.source, 'file');
    assert.deepEqual(file.todos.map((t: any) => [t.title, t.lane]), [['said aloud', 'Added in voice']]);
    assert.equal((await hall.call('GET', '/api/tasks')).body.tasks.length, 0);
  } finally { await hall.stop(); }
});

test('an agent gets Gimlé only with the seat’s own token, to read, and a user’s own entry is kept', () => {
  const dir = ground();
  const kit = path.join(dir, 'gimle');
  const parts = (extra: Record<string, string> = {}) => JSON.parse(execFileSync('python3', [HOUSE, 'parts', '--json'], {
    encoding: 'utf8', env: { PATH: process.env.PATH!, HOME: dir, YMIR_HOME: path.join(dir, 'ymirhome'), GIMLE_ENROL_DIR: kit, ...extra },
  })).mcp_servers;
  assert.equal(parts({ GIMLE_DOOR: 'https://board.example.test/mcp' }).gimle, undefined);
  fs.mkdirSync(path.join(kit, 'tokens'), { recursive: true });
  fs.writeFileSync(path.join(kit, 'enrol.py'), '');
  fs.writeFileSync(path.join(kit, 'tokens', 'hermes.token'), 'not-a-real-token');
  assert.equal(parts().gimle, undefined, 'no address, no entry');
  const g = parts({ GIMLE_DOOR: 'https://board.example.test/mcp' }).gimle;
  assert.ok(g.tools.include.includes('list_cards'));
  assert.ok(!g.tools.include.some((t: string) => /create|update|delete|add|move|send|stop|mint/.test(t.replace('move_', 'move'))), g.tools.include.join());
  assert.ok(!JSON.stringify(g).includes('not-a-real-token'));

  const old = path.join(dir, 'old.yaml');
  const rendered = path.join(dir, 'new.yaml');
  fs.writeFileSync(old, 'mcp_servers:\n  gimle: {command: mine}\n');
  fs.writeFileSync(rendered, 'mcp_servers:\n  gimle: {command: theirs}\n');
  const merged = execFileSync('python3', [HOUSE, 'merge', '--existing', old, '--rendered', rendered], { encoding: 'utf8' });
  assert.match(merged, /command: mine/);
});
