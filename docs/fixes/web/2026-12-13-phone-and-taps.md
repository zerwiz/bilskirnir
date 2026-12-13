## web · 2026-12-13 — typing on a phone, rooms and threads that open, every tap does something, doors that check

### Why
The operator, on his phone (Firefox for Android), 2026-12-13: *"Fix it all."* *"Why are so much not working on clicking
on???"* Four faults were named (plan 259, *Owed 2026-12-13*, items 1, 3, 4 and 5). The audit of that day measured them
(`bilskirnir-plans-vs-build-2026-12-13`, rows 1, 3, 6, 11 and 13). An addendum asked that Rooms and Threads look and
behave like Cloudroom's threads.

1. **Typing on a phone.** The caret showed and the keyboard opened, but nothing was typed. The composer was clipped
   above the keyboard and its buttons were gone.
2. **Rooms and Threads did nothing when tapped.** Every row was a display-only `<li>`. A verdict said *"Read its output
   below"* over no output.
3. **Dead taps.** Share only flashed "isn't available yet". *Add to Slack* closed its window and said nothing. At 390 px,
   21 targets were under 44 px, and Settings' menu ran off the screen.
4. **The doors page** said *"set up, not asked"* for the bell, Gimlé and Composio, with no way to ask.

### What changed

**The phone and the keyboard (item 1)**
- `web/index.html`: the viewport asks for `interactive-widget=resizes-content` and `viewport-fit=cover`.
- `web/src/lib/viewport.ts` (new): the shell's height is `--app-h`, the smaller of the layout height and the visual
  viewport's. It is kept current on every resize and scroll of either, and re-read on each frame for a moment after a
  field takes focus, because Firefox reports the visual viewport late (bugzilla 1886881). A pan the browser makes to
  reach the caret is undone, because the shell is never taller than the screen. This is the same remedy Discourse used.
  `screens.css` uses `--app-h` for the shell, the sheets and the agent settings.
- `Composer.tsx`: the auto-grow no longer collapses the box to `0px` on every key, which made the browser pan and drop
  the keyboard's composition. It grows when the text overflows and is measured again only when the text gets shorter. A
  chat that opens on a touch screen no longer takes the focus, which threw the keyboard up unasked.
- At 600 px and under, the composer is laid out as Cloudroom's is: the text takes the whole first line, and the
  buttons (each 44 px) sit under it. The box was 140 px wide, and its placeholder wrapped to three lines.

**Rooms and Threads open and act (item 3, and the Cloudroom addendum)**
- Server (`routes-plane.ts`, `plane.ts`): `GET /api/plane/rooms/:id`, `/threads/:id` and `/threads/:id/events?after=`
  are proxied. So are the plane's own verbs:
  - for a room: `run`, `pause` and `resume`;
  - for a thread: `retry`, `dismiss`, `archive`, `pin`, `unpin`, `hide`, `unhide`, `stop`, `interrupt`, `pause`,
    `resume` and `messages`.

  Every write needs a JSON body (a form from another site cannot send one) and must act on a room or thread the reader's
  place can see. A thread verb is refused before it reaches the plane when the thread does not offer it now. The plane's
  own sentence comes back, and the acting person is named in `x-bilskirnir-actor`.
- `PlaneViews.tsx`: every row is a button.
  - **A thread** opens to its whole output: a transcript of messages, commands and what they answered, verdicts and
    proofs. It also shows its runs, related threads (parent and children), its PR, and one button for each verb the
    plane offers now (verb, object, outcome). A live thread follows its run every 3 s. A chat thread can be written to.
  - **A need** opens its thread or its room.
  - **A room** opens to its facts (schedule, next run, last proven run, failures, writer, command), its prompt and its
    threads, with *Run it now* and *Switch it off* or *Switch it back on*.
  - Wide screens show the list and what is open side by side. Below 1180 px only one shows at a time, with a Back
    button.
- **As Cloudroom draws its threads:**
  - Threads are grouped: *Pinned* first, then each project (newest first), then *No project*. Each group heading folds
    away and opens again.
  - A sub-thread sits indented under its parent, drawn as a tree (`plane/group.ts`). A loop of parents is drawn once,
    and no thread is ever lost.
  - Each row carries a status dot and chip, its age, the model, the number of sub-threads, the queued messages and the
    purpose line.
  - An archive button rides at the row's end: on hover on a desk, always on a touch screen.
  - Rooms are grouped by project when there is more than one.
  - Filter tabs (Active, Needs you, Archived, All) with counts, and the plane's own search.
  - Cloudroom's inline rename is **not** built: the plane has no rename route yet. This is said here, not faked.

**Every tap does something (item 4)**
- `tests/dead-taps.mjs` (new): opens every page at 1440 and 390 px and lists everything that looks tappable. It taps
  each one from a fresh page and watches for a change, a request, a new window, a copy, a focus change or a new address.
  It also lists every target under 44 px on the phone. Taps that change the house are not pressed (each has its own
  test), and a tab that is already chosen is not counted as dead.
- Share became **Copy chat**: it copies the conversation as text and says so. A chat has no address of its own yet to
  share (audit row 7).
- *Add to Slack* says why when it fails: the window was blocked, or Composio refused.
- At 600 px and under, these became 44 px targets: the header buttons, the agent pill, the composer's buttons and its
  *Thinking* switch, the Errands and Nornir filters, *Refresh*, *Read the house again*, the Library's search label,
  Settings' *Back*, *Close* and its section menu (which scrolls sideways, every section reachable).

**The doors page checks each door (item 5)**
- `POST /api/doors/:id/check` (operator only, JSON only) runs one door's own check and answers in a sentence:
  - **the bell** sends a real test notice through `bin/notify/send.sh`, and its button says so;
  - **Gimlé** runs `enrol.py check --door <address> --json`, names the whole and broken tokens, and asks whether the
    board answers at its address;
  - **Composio** asks Composio with the key. With no key it says plainly that it needs his key
    (`COMPOSIO_API_KEY` in the hall's `.env`); it never asks for the key in the page;
  - every other door is read again.
- `DoorsView.tsx`: each door has its own button (verb, object, outcome) and shows its answer with the time it was
  checked. *"set up, not asked"* became *"not checked yet"*.

### Proof
- `server/test/plane.test.ts`, *a thread opens to its output and acts…*: output travels with the thread; events after
  a sequence number; an unoffered verb gives 409 and an unknown verb 400; retry lands; a reply lands, and an empty one
  gives 400; a room's facts and threads; pause, resume and run (naming its new thread); a form body gives 415; a member
  of another place gets 404 on read and on every write.
- `server/test/doors.test.ts`, *each door is checked on its own button…*: the bell's stand-in receives a HIGH notice
  with its key; Gimlé names its whole and broken tokens, and the board answers; Composio without a key names the key;
  an unknown door gives 404; a form body gives 415.
- `server/test/plane-group.test.ts`: the grouping and the tree, a parent loop, and the keyboard height (`measure`).
- `tests/plane-screens.mjs`, real Chromium at 1440 and 390 px against `tests/plane-standin.mjs` (invented rooms and
  threads). It covers rows with chip and age, the groups and the tree, folding, a failed thread's output, Retry, a
  running thread followed live, a chat thread written to, a sub-thread opened, a need opened, a room's threads, switch
  off and on, archive from a row, Back on a phone, no sideways scroll, every control named and 44 px, and no page
  error. Every check passed.
- `tests/phone-taps-screens.mjs`, real Chromium at 1440 px and at 390 px as Firefox for Android with touch:
  - every key lands in the composer, a second line too, and all its buttons are on screen;
  - the text box takes the whole line (356 of 370 px);
  - with the screen shrunk to 430 px as a keyboard would, the composer and its send button stay on screen, with no pan
    and the text kept;
  - Copy chat answers;
  - every door has its own check, and the Composio check and another door's check answer in words;
  - every Settings section is reachable and 44 px on the phone;
  - no sideways scroll and no page error.
  Every check passed.
- `tests/dead-taps.mjs` on the same proof hall: 18 page views, 199 taps, 0 dead, and 0 targets under 44 px on the
  phone.
- No emulator raises a real keyboard: the visual-viewport case is covered by `measure` and the shrunk screen only.
  This note records no proof on a real phone; that proof comes after release.

### Files
`server/src/{doors,plane,routes-doors,routes-plane}.ts`, `server/test/{doors,plane,plane-group}.test.ts`,
`web/index.html`, `web/src/main.tsx`, `web/src/lib/{viewport,configApi}.ts`,
`web/src/components/{Composer,ChatView,DetailsPanel,Icon}.tsx`, `web/src/components/config/DoorsView.tsx`,
`web/src/components/plane/{PlaneViews.tsx,group.ts}`, `web/src/styles/{screens,plane,config}.css`,
`tests/{dead-taps,plane-screens,plane-standin,phone-taps-screens}.mjs`.
