## data home · 2026-11-28 — the hall opens the same home however it is started, so chats and memory stay

### Fault
Chats and memory seemed to disappear between updates. Nothing was deleted: a second, empty hall had opened.

`scripts/data-home.sh` looked for the Ymir home only in a Ymir tree above the app, or in `$YMIR_HOME`. An installed
release sits outside any such tree, and a start from the desktop launcher carries no `YMIR_HOME`. The script then
fell back to `${XDG_DATA_HOME}/ymir/bilskirnir` and relinked the release's `data` and `.env` there. A start from a
terminal relinked them back. `setup.sh` already used the right resolver; the data door did not.

### Fix
- `data-home.sh` asks `scripts/ymir-root.sh`: `YMIR_HOME`, the recorded choice, then the default home when it exists.
  The XDG folder is used only on a machine with no Ymir home.
- A hall that exists only in the XDG folder moves into the home, as other stray halls already did.
- Two halls with state of their own are never mixed silently: the script names the second one and the command.
- `scripts/hall-merge.py <from> <into> [--apply]` copies the second hall's conversations (as past conversations),
  agents, routines, tasks, memories and memory files. It backs the target up first, leaves the source's data in
  place, can be run again, and refuses while the target hall runs. It does not merge the engine's own session
  store (`engines/*/state.db`); that stays in the source.

### Where the state lives
All of it is under the data home: `.env`, `data/grokbot.db` (conversations), `data/engines/` (each agent's engine
home, sessions and memory), `data/models/`, `data/desk/`. Files an agent saves to its shelf are in the desk
container's named volume, which a recreated container keeps. A release holds only links.

### Proof
`tests/update-keeps.sh` (two releases, both ways of starting, the merge) and `server/test/update-keeps.test.ts`
(a restart keeps the chats; a merge on the server's real schema passes `integrity_check` and `foreign_key_check`).
All on synthetic halls; both run in CI.
