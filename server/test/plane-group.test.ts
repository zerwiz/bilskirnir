import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupThreads } from '../../web/src/components/plane/group.ts';
import { measure } from '../../web/src/lib/viewport.ts';

// the Threads page's list, grouped as Cloudroom's sidebar groups it (the addendum to brief item 3, 2026-12-13)
const t = (id: string, at: number, more: Record<string, unknown> = {}) => ({
  id, room_id: null, title: id, place: null, state: 'done', reason: null, verdict: null, updated_at: new Date(Date.UTC(2026, 11, 13, 0, at)).toISOString(),
  purpose: null, progress: null, seat: null, activity: null, pr: null, ...more,
}) as any;

test('threads group as Cloudroom groups them: Pinned first, then projects by newest, no project last; sub-threads under their parent', () => {
  const groups = groupThreads([
    t('loose', 50),
    t('old-north', 1, { project: 'north' }),
    t('pinned-one', 2, { project: 'north', pinned: true }),
    t('south', 40, { project: 'south' }),
    t('north-new', 30, { project: 'north' }),
    t('child-b', 31, { project: 'north', parent_id: 'north-new' }),
    t('child-a', 35, { project: 'south', parent_id: 'north-new' }),
    t('grandchild', 36, { parent_id: 'child-a' }),
    t('orphan', 20, { project: 'north', parent_id: 'not-in-the-list' }),
  ]);
  assert.deepEqual(groups.map((g) => g.label), ['Pinned', 'south', 'north', 'No project']);
  const north = groups.find((g) => g.label === 'north')!;
  assert.deepEqual(north.rows.map((r) => [r.t.id, r.depth]), [['north-new', 0], ['child-a', 1], ['grandchild', 2], ['child-b', 1], ['orphan', 0], ['old-north', 0]]);
  // every thread is drawn exactly once
  assert.equal(groups.flatMap((g) => g.rows).length, 9);
});

test('a parent loop is drawn once, never forever, and never lost', () => {
  const groups = groupThreads([t('a', 1, { parent_id: 'b' }), t('b', 2, { parent_id: 'a' }), t('c', 3)]);
  assert.deepEqual(groups.flatMap((g) => g.rows.map((r) => [r.t.id, r.depth])), [['c', 0], ['b', 0], ['a', 1]]);
});

test('the shell is as tall as the smaller of the layout and the visual viewport (a phone keyboard)', () => {
  assert.equal(measure({ innerHeight: 844, visualViewport: { height: 430.4 } }), 430);
  assert.equal(measure({ innerHeight: 430, visualViewport: { height: 844 } }), 430);
  assert.equal(measure({ innerHeight: 844, visualViewport: null }), 844);
  assert.equal(measure({ innerHeight: 844, visualViewport: { height: 0 } }), 844);
});
