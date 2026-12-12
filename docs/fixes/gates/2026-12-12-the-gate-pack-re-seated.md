## gates · 2026-12-12 — the gate pack re-seated at Ymir's main

### Why
Every pull request here failed the `gates` check: `bin/gates/vendor-sync.sh --behind main` found eight wards behind
Ymir's main (the pack was seated at Ymir `83039d8923c4`; Ymir's main is `e69b3241ff29`). Ymir's pack list had also
gained `bin/gates/guards/target.py` (zerwiz/ymir#1052), which the newer `pr-identity-guard.sh` calls, so updating the
copies alone would have left that ward unable to run.

### What changed
Re-seated with Ymir's own door, `bin/gates/pack.sh seat <this repo> --no-hooks`, from a Ymir checkout at
`e69b3241ff29`: the eight wards brought current, `target.py` added, and `VENDORED` rewritten from Ymir's
`bin/gates/pack/files.txt` with the new `ymir_ref`. No copy was edited by hand. The newer public ward refuses a private
network address even in a test, so the one non-loopback example in `server/test/walls.test.ts` is now a documentation
address (`192.0.2.4`, RFC 5737); the test proves the same thing.

### Proof
- `bin/gates/vendor-sync.sh --check`: 27 files in step with Ymir `e69b3241ff29`; `--behind main` read as CI reads it
  (over https): in step.
- `tests/gates.test.sh`: 16 passed, 0 failed (run without a GitHub token, as CI's step runs; with a token in the
  environment the PR-body case reads the live pull request of the same number instead of the planted one).
- `bin/gates/run-gates.sh tree` (CI posture): clean. `server/test/walls.test.ts`: 4 pass.
