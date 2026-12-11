import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ground, raise, stubDoor } from './hall-under-test.js';

const LANES = `cat <<'EOF'
lanes[1]{count,source}:
  "2","the fleet registry"
lane[2]{lane,lock,state,pid,name,started,running}:
  "1","/private/lock-1","held","42","a build","2026-12-12T00:00:00Z","3m"
  "2","/private/lock-2","free","","","",""
EOF`;
const MODELS = `cat <<'EOF'
providers[2]{provider,models}:
  "example-online","16"
  "example-local","7"
EOF`;

test('the house page shows the heavy lanes and the model catalogue, read from their doors, and keeps the lock paths back', async () => {
  const dir = ground();
  stubDoor(dir, 'bin/heavy-slot.sh', LANES);
  stubDoor(dir, 'bin/model/catalog.sh', MODELS);
  const hall = await raise({}, dir);
  try {
    const r = (await hall.call('GET', '/api/hall')).body;
    assert.deepEqual([r.lanes.status, r.lanes.count, r.lanes.source], ['ok', '2', 'the fleet registry']);
    assert.deepEqual(r.lanes.rows.map((l: any) => [l.lane, l.state, l.name, l.running]), [['1', 'held', 'a build', '3m'], ['2', 'free', '', '']]);
    assert.deepEqual(r.models, { status: 'ok', providers: [{ provider: 'example-online', models: '16' }, { provider: 'example-local', models: '7' }] });
    assert.ok(!JSON.stringify(r).includes('/private/'));
  } finally { await hall.stop(); }
});

test('with no door, the page says which one is missing, never a zero', async () => {
  const hall = await raise();
  try {
    const r = (await hall.call('GET', '/api/hall')).body;
    assert.equal(r.lanes.status, 'silent');
    assert.match(r.lanes.reason, /heavy-slot\.sh/);
    assert.equal(r.models.status, 'silent');
    assert.match(r.models.reason, /catalog\.sh/);
  } finally { await hall.stop(); }
});
