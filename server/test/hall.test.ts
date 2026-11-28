import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ground, raise, stubDoor } from './hall-under-test.js';

const SEATS = `cat <<'EOF'
seats[1]{panes,live,working,shells}:
  "3","2","1","1"
panes[N]{id,agent,status,cwd}:
  "w1:p1","claude","working","~/a"
  "w1:p2","pi","idle","~/b"
  "w1:p3","shell","-","~"
orphans[1]{pane,cwd}:
  "w1:p3","~"
EOF`;
const WHO = `cat <<'EOF'
helm[1]{seat,role,charter,host,fleetrole,fleet,pin,behind,gen,pid,heartbeat_age_s,identity,missing,state_dir,queue,room}:
  "Seat","claude","planning · mail","box","dev","a fleet","abc","0","1","2","6","held","none","/private/state","/private/queue","/private/room"
EOF`;

test('the hall shows the seats and the arm agent for agent, and keeps the paths back', async () => {
  const dir = ground();
  stubDoor(dir, 'bin/seat/seats.sh', SEATS);
  stubDoor(dir, 'bin/voice/rodd-arm.sh', WHO);
  const hall = await raise({}, dir);
  try {
    assert.equal((await fetch(`${hall.url}/api/hall`)).status, 401);
    const r = (await hall.call('GET', '/api/hall')).body;
    assert.deepEqual(r.seats.rows.map((s: any) => [s.pane, s.agent, s.status]), [['w1:p1', 'claude', 'working'], ['w1:p2', 'pi', 'idle'], ['w1:p3', 'shell', '-']]);
    assert.equal(r.arm.status, 'held');
    assert.equal(r.arm.holder.seat, 'Seat');
    assert.ok(!JSON.stringify(r).includes('/private/'));

    fs.writeFileSync(path.join(dir, 'runtime/bin/voice/rodd-arm.sh'), 'echo "no arm is held"; echo "rodd-arm: the lease is stale" >&2; exit 3\n');
    const after = (await hall.call('GET', '/api/hall')).body;
    assert.equal(after.arm.status, 'vacant');
    assert.match(after.arm.reason, /stale/);
  } finally { await hall.stop(); }
});

test('with no Ymir on the machine the page says which door is missing', async () => {
  const hall = await raise();
  try {
    const r = (await hall.call('GET', '/api/hall')).body;
    assert.equal(r.seats.status, 'silent');
    assert.match(r.seats.reason, /seats\.sh/);
    assert.equal(r.arm.status, 'silent');
  } finally { await hall.stop(); }
});
