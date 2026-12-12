// library-fixture.mjs — an invented home and runtime for the Library's pictures and proofs. Every name, plan and
// line in it is made up; none of it is anyone's.
//
//   node tests/library-fixture.mjs <dir>     writes <dir>/home and <dir>/runtime
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) { console.error('usage: node tests/library-fixture.mjs <dir>'); process.exit(2); }
const home = path.join(dir, 'home');
const rt = path.join(dir, 'runtime');
const put = (root, rel, body) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };

const plan = (n, title, status, body, log) => `# Plan ${n} — ${title}

**Status:** ${status}

${body}

## CHANGE LOG

${log.map((l) => `- ${l}`).join('\n')}
`;

put(home, 'svartalfaheim/northwind/plans/README.md', `# Northwind plans

| # | Plan | Status |
|---|---|---|
| 101 | [The orchard map](101-the-orchard-map.md) | building |
| 102 | [Lanterns for the long road](102-lanterns-for-the-long-road.md) | idea |
`);
put(home, 'svartalfaheim/northwind/plans/101-the-orchard-map.md', plan(101, 'The orchard map', 'building — the first two rows are drawn',
  `## 1 · Why\n\nThe orchard has forty rows and nobody knows which tree bore fruit last year.\n\n## 2 · What we build\n\n- A map of every row.\n- A note per tree, read in place.\n`,
  ['2026-12-01 — written by a worker at the keeper\'s word.', '2026-12-09 — row two drawn; status set to building.']));
put(home, 'svartalfaheim/northwind/plans/102-lanterns-for-the-long-road.md', plan(102, 'Lanterns for the long road', 'idea',
  'A lantern every mile, lit at dusk.', ['2026-12-05 — written.']));
put(home, 'svartalfaheim/northwind/projects/mill/plans/007-the-mill-wheel.md', plan(7, 'The mill wheel', 'done',
  'The wheel turns again.', ['2026-11-20 — written.', '2026-12-02 — done: the wheel turned for a week.']));
put(home, 'svartalfaheim/southmoor/plans/201-the-ferry.md', plan(201, 'The ferry', 'paused', 'The ferry waits for spring.', ['2026-11-30 — written.']));

put(home, 'hodd/docs/2026-12-11-what-we-found.md', `---
kind: index
status: live
owner: the keeper
---
# What we found, in one place

One page that points at everything found this week. Each line names the file.

## The orchard

- **The plan:** \`svartalfaheim/northwind/plans/101-the-orchard-map.md\` — the map, row by row.
- **The mill:** \`…/northwind/projects/mill/plans/007-the-mill-wheel.md\` — the wheel turns again.
- **The worker's report:** \`state/eindri-reports/orchard-rows.md\`.

## Still owed

- Decide the ferry (\`svartalfaheim/southmoor/plans/201-the-ferry.md\`).
- A file that is not there: \`${'hodd'}/docs/never-written.md\`.
`);
put(home, 'hodd/docs/devtools/the-loom.md', '# The loom\n\nHow the loom is threaded.\n');
put(home, 'hodd/docs/audits/2026-12-10-council.md', '# The council of 10 December\n\nRuling: build the orchard map first.\n');
put(home, 'hodd/machines/anvil/plans/001-a-new-disk.md', plan(1, 'A new disk for the anvil', 'building', 'The old disk is full.', ['2026-12-03 — written.']));
put(home, 'state/eindri-reports/orchard-rows.md', '# Orchard rows — report\n\nTwo rows drawn. Plan 101 moves on.\n');
put(home, 'state/eindri-questions/which-row-first.md', '# Which row first?\n\nThe worker asks whether to start at the river or the road.\n');
put(home, 'state/D-3.decision', '{"event":"asked","at":"2026-12-10T09:00:00Z","question":"Light the lanterns at dusk or at dark?"}\n');
put(home, 'state/decisions/D-2.decision', '{"event":"asked","at":"2026-12-08T09:00:00Z","question":"Paint the mill wheel?"}\n{"event":"answered","at":"2026-12-09T10:00:00Z","answer":"yes, red"}\n');
put(home, 'hodd/data/retired-branches-2026-12-10-mill.md', '# Retired branches\n\n| Branch | Last commit |\n|---|---|\n| worker/old-wheel | abc1234 |\n');
put(home, 'life/personal/me/todo.md', `# The keeper's list

## Today

- [ ] Water the orchard's second row
- [ ] Decide the ferry (plan 201)

## This week

- [ ] Oil the mill wheel
- [x] Mend the north gate
`);
put(home, 'state/voice/todos.jsonl', '{"op":"add","id":"v1","text":"Buy lamp oil","at":"2026-12-10T08:00:00Z"}\n');
put(home, 'hodd/identity/operator.yaml', 'name: The keeper\n');
put(home, 'hodd/identity/gimle-access.yaml', 'people:\n  - email: guest@example.test\n    companies: { Northwind: member, Atelier: member }\n');

put(rt, 'docs/fixes/mill/2026-12-02-the-wheel-turns.md', '# The wheel turns\n\nThe axle was dry. It is greased now.\n');
put(rt, 'docs/runbooks/lighting-the-lanterns.md', '# Lighting the lanterns\n\n1. Fetch the oil.\n2. Light from the east.\n');
put(rt, 'docs/features/the-orchard-map.md', '# The orchard map\n\nA page per tree.\n');
put(rt, 'FEATURES.md', '# Features\n\n- The orchard map\n- The mill wheel\n');
// stand-ins for two of the runtime's doors, so the house page has something invented to show
const door = (rel, toon) => { put(rt, rel, `#!/usr/bin/env bash\ncat <<'EOF'\n${toon}EOF\n`); fs.chmodSync(path.join(rt, rel), 0o755); };
door('bin/heavy-slot.sh', 'lanes[1]{count,source}:\n  "2","the fleet registry"\nlane[2]{lane,lock,state,pid,name,started,running}:\n  "1","-","held","7","the mill\'s build","2026-12-12T00:00:00Z","4m"\n  "2","-","free","","","",""\n');
door('bin/model/catalog.sh', 'providers[3]{provider,models}:\n  "example-online","16"\n  "example-local","7"\n  "example-rail","26"\n');
put(rt, 'bin/records/todo.sh', `#!/usr/bin/env bash\n[ "$1" = list ] && echo '{"cards":[{"card":1,"title":"Water the orchard","state":"Today"},{"card":2,"title":"Oil the mill wheel","state":"This week"},{"card":3,"title":"Mend the north gate","state":"Done"}]}'\n`);
fs.chmodSync(path.join(rt, 'bin/records/todo.sh'), 0o755);
put(rt, 'bin/agents/figures.sh', `#!/usr/bin/env bash\n[ "$1" = --json ] && echo '{"figures":[{"figure":"smith","name":"The smith","descriptor":"forges what is asked","crafts":["build"],"model":"example-model"}],"projects":[{"id":"orchard","name":"The orchard"}]}'\n`);
fs.chmodSync(path.join(rt, 'bin/agents/figures.sh'), 0o755);
console.log(`invented home at ${home}, runtime at ${rt}`);
