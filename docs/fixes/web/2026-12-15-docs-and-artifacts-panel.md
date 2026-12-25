# Bilskirnir had no place where he and an agent make something together (plan 452)

**Problem.** Documents were edited by agents out of sight and he saw the result afterwards. Nothing drew a diagram,
a page or a small app beside the conversation, and an agent could not be told "undo that" about its own edit.

**Cause.** The hall had a read-only Library and chat, with no document of its own: no identifier an agent could edit
by, no versions, no range of what changed, and no safe place to draw code an agent had written.

**Fix.** One Docs and Artifacts surface, `docs/the-docs-panel.md` tells it from his side:

- `server/src/docs.ts` keeps documents and their versions. An edit names the range it changed; undo is a new version
  restoring the parent; typing by hand merges into one version. A Library path opens in place; save goes only through
  the home's own door (`bin/vault/home-sync.sh begin`, then `ship`), only for the home's docs and plans, with a
  CHANGE LOG line, and never for the vault or the repository.
- `server/src/agent/tools.ts` gives every agent `doc_open`, `doc_create`, `doc_read`, `doc_list`, `doc_edit`,
  `doc_undo`, `doc_save` (over MCP, so Hermes and pi both have them).
- `server/src/artifact-frame.ts` draws HTML, SVG, Mermaid, React and code artifacts in a frame whose own page policy
  says `sandbox allow-scripts` with no `allow-same-origin` and `connect-src 'none'`: an opaque origin with no cookie,
  no page access and no network. Its only roads out are two questions it asks the page that holds it, by message:
  its own stored values (`window.storage`, kept in the hall) and one question to the person's own agent engine
  (`window.claude.complete`, no key in the page). React 18 and Mermaid 11 (both MIT) are served by the hall, because
  the frame can reach nothing else.
- `web/src/docs/` is the panel: beside the chat on a wide screen, over it on a tablet, a whole screen on a phone. The
  agent's insertion is written onto the page a few characters at a time and lit behind the text, with the agent's
  one-line note in the status strip. "Undo that", "save", "stop" and "show me", said as a whole short line in a
  call, work the panel at once (`web/src/docs/voice-commands.ts`); an undo is guarded so the panel and the agent
  hearing the same words cannot undo twice.
- `scripts/apk-gate.sh` is the APK test environment of the runbook: a fenced hall, the debug build, a headless
  Android 14 emulator, the app's own WebView driven over its DevTools socket, and logcat. The debug build alone
  allows cleartext, and only to the loopback names the gate uses (`app/src/debug/`); the release build is unchanged.

**Test.** `server/test/docs.test.ts` (versions, undo, the double hearing, Library open, save through a stubbed home
door with its CHANGE LOG line, the frame's policy, storage, ask, and an agent editing over MCP while an event stream
is open), `server/test/docs-browser.test.ts` (a real Chromium on a wide screen and a phone: the writing, "undo that",
a hostile artifact that reaches no cookie, no parent, no fetch and no image, storage through the bridge, Mermaid and
React drawing, the 44 px targets), `tests/doc-voice.mts` (the words), and `scripts/apk-gate.sh` (the phone).

**Added 2026-12-25 (plan 452 build, errand plan452-build).** Two gaps the first build named are closed:

- *AI inside an artifact on a pi agent.* `server/src/docs-ask.ts` asked only a Hermes gateway; an agent on the pi
  engine got a plain refusal. Now a pi agent is asked through its own `pi --mode rpc`, in a generation of its own
  (apart from the chat's), with no built-in tools, one question at a time per agent, stopped and forgotten when
  answered, so a question never lands in the chat's memory and the next question starts fresh.
- *Save through the real home door.* It was proven only against a stub door. `server/test/docs.test.ts` now also runs
  the house's own `bin/vault/home-sync.sh` against a throwaway home with its own remote, and checks the text and its
  CHANGE LOG line are committed and pushed (skipped on a machine without the door). It showed that the door needs a
  git identity in the hall's environment, which the house's own machines have.

**Not done here.** The house voice itself (Vár's speech) is not exercised by the gate, because fenced ground has no
voice engine; the off-home-network leg needs the public road. Both are named in the gate's report.
