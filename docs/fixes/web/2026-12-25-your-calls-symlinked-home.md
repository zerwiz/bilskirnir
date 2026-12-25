# Your calls: an answer read through a symlinked shelf of the home is committed, not only written

**Problem.** The operator's home was re-laid out so that `hodd` is a symlink to `private-hodd`, and git tracks the
files under `private-hodd/`. Your calls reads the masterplan, the council audits and the problem registers through
`hodd/…` and handed the home door that spelling: `home-sync.sh ship … hodd/docs/masterplan.md`. `git add` refuses a
path beyond a symbolic link. On a home door that does not canonicalise the path itself, every tap ended in "Written in
the home, not yet pushed: home-sync: git add failed: hodd/docs/masterplan.md". The answer stayed in the working tree
and was never pushed. Gimlé's Needs you answers calls through this same door, so it failed the same way.

**Fix.** `server/src/calls.ts` has `tracked(file)`: a home path resolved through its real directory, as the home's
git tracks it (`hodd/docs/masterplan.md` becomes `private-hodd/docs/masterplan.md`). The file itself is not resolved,
so a link tracked as a link stays one. A path that cannot be resolved, or lies outside the home, keeps its spelling.
Every path the answer wrote goes through it before `home-sync.sh ship`, and the answer's `written` list and the arm's
wake name the tracked paths. The list still shows each call's source as it was read (`hodd/…`).

The Ymir home door (`bin/vault/home-sync.sh`) has canonicalised `hodd/…` itself since ymir PR #1304. This makes the
hall right on a machine whose door is older, and on any other symlinked shelf.

**Proof.** `server/test/calls-symlinked-home.test.ts`: a real git home with `hodd -> private-hodd` and a bare remote,
and a stand-in home door that stages exactly the paths it is given, commits and pushes. Git refuses `hodd/…`; a tap
on a call read through `hodd/…` is shipped as `private-hodd/…` and found on the remote. With the old line restored,
the tap test fails with "Written in the home, not yet pushed". `server/test/calls.test.ts` passes unchanged.
