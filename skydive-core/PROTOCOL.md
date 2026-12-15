# Skydive core — what every platform shares

`skydive/core/` is plain ES modules: no Node, no DOM, `fetch` injected. A desktop process, a web view or a server
door can import it. Only the platform half differs.

## Shapes

- **Frame** — `{ mime, data (base64), width, height }`; longest side at most 1568. Held in memory, never stored.
- **Mark** — coordinates are integers `0..1000` of the frame:
  - `{ type: "box", x1, y1, x2, y2, label }`
  - `{ type: "arrow", x1, y1, x2, y2, label }` — `x2,y2` is the thing pointed at
  - `{ type: "label", x, y, text }`
- **Reply** — `{ answer, marks }`, at most 12 marks. Asked to act: `{ answer, done, action }`, one step.
- **Action** — `{ do: "click", x, y, button, double }` · `{ do: "type", text }` · `{ do: "key", keys }` ·
  `{ do: "scroll", x, y, dy }` (positive is down), each with `label` and `risk`
  (`""`, `send`, `delete`, `pay`, `signin`, `outside`, `shell`). `actions.mjs` judges the risk again itself.
  The computer actions, for a platform that can do them: `{ do: "launch", app }` · `{ do: "focus", title }` ·
  `{ do: "url", url, newTab }` (http or https only) · `{ do: "open", path }` (absolute, no `..`). A platform without
  them refuses the step. A terminal started by `launch` is a `shell` step and waits for the person's own yes.
  The same core drives Rödd's desk and Bilskirnir's computer (`skydive-core/` there is this folder, byte for byte).
- **Context** — `{ windows: [{app,title}], active, passwordFocused: true|false|null, deskBusy: "", sealed: "" }`.
  A context that cannot be read refuses.

## What a platform supplies

| call | desktop (Wayland, Hyprland) | an Android app would use |
|---|---|---|
| `context()` | `hyprctl`, the desk door, AT-SPI | the accessibility node tree, the foreground package |
| `capture()` | `grim`, to stdout | MediaProjection |
| `scrub()` | tesseract, on the device | an on-device text reader, or the node tree |
| `draw()` / `clear()` | a Quickshell layer-shell surface | a click-through `SYSTEM_ALERT_WINDOW` overlay |
| `perform()` / `userMoved()` | `wtype`, `ydotool`, the Hyprland cursor | an AccessibilityService |
| `log()` | one line per act | the same |

The walls (`walls.mjs`), the model road (`model.mjs`), the mode and its stop (`session.mjs`) and the tools the voice
mind is given (`tools.mjs`) are the same everywhere. A device that sends frames to a server door for the model call
keeps its own walls: they run before the frame leaves the device. A yes comes only from the person's transcript or
tap (`session.heard` / `session.approve`), never from the model.

## CHANGE LOG

- 2026-12-15 — sindri (errand bilskirnir-s-computer-fo), for the operator. Added the computer actions (launch, focus, url,
  open) to the shapes. Why: Vár in Bilskirnir drives the shared computer through this same core and needs to start apps,
  bring windows forward, open pages in tabs and open files. Source: the operator's ask through Kvasir, 2026-12-15 17:55.

- 2026-12-15 — rodd rework seat. Opening entry. A yes is spent on the one step it was asked for (`errand.approved`
  resets when a risky step is performed). Why: review of PR #15 found one yes approving every later risky step.
  Source: PR #15 review.
