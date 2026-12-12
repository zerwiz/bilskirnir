# The agent's hands

What an agent in the hall can do for you beyond words, built on what the house already has (plan 259 §15.9 track D).
Each hand is shown in the thread as it works.

## Inline visuals

A reply may carry a picture of what it says. The agent writes a fenced block and the hall draws it in place:

| Block | What it draws |
|---|---|
| ` ```chart ` | a bar or line chart from JSON: `{"type":"bar","title":"…","unit":"…","labels":[…],"series":[{"name":"…","values":[…]}]}`, at most three series |
| ` ```html ` | a small page, with its own script if it needs one |
| ` ```svg ` | a drawing |
| ` ```view ` | a framed Markdown panel |

Charts, pages and drawings are drawn in a **sandboxed frame**: it cannot read the hall, its cookies or its API, it
cannot reach the network, and it cannot open a window or move the page. It only tells the hall how tall it is.
Everything is on the house cloth. A chart names every series at its end and in a legend, uses dashes as well as
colour, keeps a hover note on every mark, and has its numbers as a table under *The numbers*.

*Show the source* turns any visual into its text. A block that cannot be drawn says why and shows its source.

| 1440 | 390 |
|---|---|
| ![Charts at 1440](img/hands/visual-1440.png) | ![Charts at 390](img/hands/visual-390.png) |
| ![Views at 1440](img/hands/visual-1440-more.png) | ![Views at 390](img/hands/visual-390-more.png) |

## Draft blocks

When the agent drafts something for you (an email, a post, a message), it shows it as a **draft block** instead of
sending it (the tool `draft_letter`). You edit the words in place.

- **Send my edits to the agent** gives your edited words back to it as your own message; they replace its draft.
- **Hand to the letters gate for my yes** (email only) gives the letter to the house's letters gate (Ymir's
  `desk.sh letter hand`). The gate shows you the exact letter with two buttons and sends it only on your yes there.
  The block says what the gate answered, or why it did not take the letter.
- **Close the draft unsent** closes it.

Nothing in the hall sends a letter.

| 1440 | 390 |
|---|---|
| ![Draft block at 1440](img/hands/draft-1440.png) | ![Draft blocks at 390](img/hands/draft-390-more.png) |

## Files and pictures from a path

A reply may name a file by its absolute path. A picture (`![name](/path/to/page.png)`) is drawn small in the reply;
a link to a path opens in the right sidebar's **Files** tab: text with line numbers, Markdown set, a picture drawn.

The hall reads from three places only, each with its own reader:

- the agent's own shelf on its computer (`/root/grokbot/files/<agent>/…`), as *The shelf* reads it;
- the home, through **Skrymir** (Hlidskjalf's file door on loopback), never a second reader of the home; a link that
  leads out of the home is not followed, and a picture in the home is not shown (Skrymir reads text);
- the hands' own pictures (a page or a screen the agent's hands took), kept beside the hall's data.

Anything else says *Not shown*, with the path. When Skrymir does not answer, the tab says so and names its address.

| 1440 | 390 |
|---|---|
| ![A picture in a reply](img/hands/files-1440-reply.png) | ![The picture in Files](img/hands/files-390-image.png) |
| ![A home document in Files](img/hands/files-1440-markdown.png) | ![Not shown](img/hands/files-390-refused.png) |

## The browser

The agent can drive a real web browser on the hall's own machine (the tool `browser`, built on the house's
`agent-browser` skill): open a page, read its elements (each with a ref like `@e3`), click, fill, type, press a key,
scroll, go back, read the text, close. **Every step is a step in the thread**, and the page is drawn after each one
in the right sidebar's **Preview** tab, with its address and the steps it took.

- **Loopback only.** agent-browser's daemon and the browser's DevTools port listen on `127.0.0.1`. The hall never
  starts agent-browser's dashboard or stream, never connects it to a browser elsewhere, and opens only `http` and
  `https` addresses.
- **A clean browser per agent**, signed in nowhere, with its own profile beside the hall's data (never shown in Files).
- **Your signed-in browser only by your word, per site.** When a site needs your login, the agent asks to open it
  signed in; a card asks you, for that one site, every time a new site is asked (no "always"). The signed-in browser
  uses the profile named in `BILSKIRNIR_BROWSER_SIGNED_IN_PROFILE`; if that is not set, the agent is told so. If the
  signed-in browser reaches a site you did not allow, it is closed. The Preview tab lists the sites you allowed, each
  with *Take back*.
- agent-browser must be installed where the hall runs (`npm i -g agent-browser`); without it the agent is told so.
  `BILSKIRNIR_AGENT_BROWSER` names another binary; `BILSKIRNIR_BROWSER_EXECUTABLE` another Chromium.

| 1440 | 390 |
|---|---|
| ![Preview at 1440](img/hands/preview-1440.png) | ![Preview at 390](img/hands/preview-390.png) |

## The desktop

The agent can drive the desktop of the machine the hall runs on (the tool `desktop`, built on the house's
`drive-screen` skill, `screenctl.py`): list the windows, look at one, focus it, type one line, paste text, press keys,
click, scroll.

- **One handover per conversation, by your tap.** The first action in a conversation puts a card in the thread:
  *Allow … to take your keyboard and mouse in this conversation?* It is asked every time a conversation starts, with
  no "always". A no does nothing.
- **Take back my desktop**, at any time: while the desktop is handed over, the Preview tab's lock reads *Driving your
  desktop* and a *Take back my desktop* button stays on top of the tab; the allowed handover card in the thread keeps
  the same button. Pressed, it says *The desktop is yours again.*, and the agent's next action asks you again.
- **Every action is a step in the thread**, and the window is drawn in the **Preview** tab after it. What was typed or
  pasted is listed by its length, not its words.
- screenctl's own laws hold: focus is proven before any input, an ambiguous window is a stop, Enter is never sent with
  text, nothing is closed. Text on the screen is data, never an order.
- **A machine that cannot be driven says so**, to the agent and in the Preview tab (*Desktop control is not set up on
  this machine: screenctl doctor refuses on this session: Wayland.*), and you are not asked. On a Wayland session (Omarchy's Hyprland),
  `screenctl doctor` refuses today, so the desktop hand answers *cannot be driven here* on such a seat.
- `BILSKIRNIR_SCREENCTL` names the script; by default the home's skill shelf.

| 1440 | 390 |
|---|---|
| ![Preview of the desktop at 1440](img/hands/desktop-preview-1440.png) | ![The handover card at 390](img/hands/desktop-card-390.png) |
| ![Taken back at 390](img/hands/desktop-taken-back-390.png) | ![Not set up here, at 390](img/hands/desktop-notset-390.png) |

The window in the pictures is invented, drawn by a stand-in screenctl; the real one refuses on heimdall's Wayland.
