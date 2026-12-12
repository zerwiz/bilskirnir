# The Library

The Library is the hall's reading room over the house (plan 259 §15.13 and §15.14). It opens from **Library** in the
left sidebar.

## What it reads

Everything is read **in place**, by path, every time it is opened. Nothing is copied into the hall, and nothing in the
Library writes.

| Shelf | Where it reads from |
|---|---|
| Plans | every realm's plan ledger in the home: `$YMIR_HOME/svartalfaheim/<realm>/plans/`, `…/projects/<project>/plans/`, `…/workspace/<project>/plans/` |
| To-do | `$YMIR_HOME/life/personal/me/todo.md` and the voice ledger `$YMIR_HOME/state/voice/todos.jsonl`; the page also says where the live list is (the board, through `/api/todos`) |
| Docs | `$YMIR_HOME/hodd/docs/` |
| Council audits | `$YMIR_HOME/hodd/docs/audits/` |
| Machines' plans | `$YMIR_HOME/hodd/machines/<machine>/plans/` |
| Worker reports | `$YMIR_HOME/state/eindri-reports/` |
| Questions for the helm | `$YMIR_HOME/state/eindri-questions/` |
| Decisions | the decisions ledger: `$YMIR_HOME/state/<id>.decision` (open) and `$YMIR_HOME/state/decisions/` (answered) |
| Retired branches | `$YMIR_HOME/hodd/data/retired-branches*` |
| Memory ledger | `$YMIR_HOME/state/ward/mem-ledger.jsonl` |
| Canary | `$YMIR_HOME/state/canary/` (the last run, the history, the open break) |
| Gróa's faults | `$YMIR_HOME/state/groa/faults/` |
| Fix notes, Runbooks, Features | the Ymir runtime's `docs/fixes/`, `docs/runbooks/`, `docs/features/` and `FEATURES.md` |
| Files the bots made | each bot's own folder on its computer (the Library the hall always had) |

The home is `$YMIR_HOME` and the runtime is `$YMIR_RUNTIME_DIR`, each with its one documented default
(`server/src/lib/ymir.ts`). A shelf with nothing on it says so, and names where it reads from.

## The rules it keeps

It keeps Skrymir's rules (Hlidskjalf's file reader): one folder level per request; dot entries, `.git`,
`$YMIR_HOME/hodd/secrets` and the vault are never listed or read; a file over 512 KB is named but not sent. It is narrower than
Skrymir: only the shelves above are open, and a link is followed **before** it is checked, so a link on a shelf that
leads anywhere else is not listed and not read.

## Who sees what

- **The operator** (the hall's `LOCAL_OPERATOR`, or an address in the home's `$YMIR_HOME/hodd/identity/operator.yaml`) sees every
  shelf.
- **Anyone else** sees only the plan ledgers of the realms Gimlé's access list (`$YMIR_HOME/hodd/identity/gimle-access.yaml`)
  gives them, matched by place name without case or punctuation, and no house-wide shelf. There is no second list.
- Both files are read on every request: a change to the list is seen at once, and a list that cannot be read opens
  nothing. The page says above the shelves what the reader sees and why.

## How a page is shown

Markdown is rendered in the house's reading face, with a document's front matter as a short list of facts. JSON is
re-indented; anything else is shown with line numbers that are not part of a selection.

## The start page

The operator's Library opens on the house's index of what was found (`$YMIR_HOME/hodd/docs/2026-12-11-what-we-found.md`).
In any Markdown page, a path the page names opens in the Library when it is on a shelf the reader may read; a path
shortened with `…/` opens when exactly one file ends that way; a pull request named `owner/repo#n` opens on GitHub. The
open page is kept in the address as `#library=<path>`.

## A plan

A plan on a realm's or a machine's plan shelf opens with its status line, the newest entries of its CHANGE LOG, and,
when the plane answers, the threads that name it and their pull requests. The plane is read through
`BILSKIRNIR_PLANE_URL` (loopback only) with the token in `BILSKIRNIR_PLANE_TOKEN_FILE`; until it runs, the page says
*the plane is not running yet*. Someone other than the operator sees only the threads of their own place.

## Search

The field over the shelves searches the titles, paths and text of every page the reader may read. A page must hold
every word. Titles come first, then paths, then text, newest first; at most 60. Files are read in place on each search.
Below the pages, *In past conversations* lists the reader's own agents' conversations that hold every word in one
message, each once; one opens read-only in the Library, with a way to keep it as a file.

## Rooms and Threads

Under *Library* the sidebar has *Rooms* and *Threads*, read from the plane (plan 259 §15.10). Until the plane runs,
each says *The plane is not running yet*; when it does not answer, *The plane is not answering*. Rooms shows what needs
you and each room's health in words; Threads lists and searches the threads with their pull requests. A house room or
thread (no place) is the operator's alone.

## On the house page

*The house* also shows the heavy lanes (`bin/heavy-slot.sh status`) and the model catalogue
(`bin/model/catalog.sh --providers`), read from their doors when the page is opened.

## The API

`GET /api/library` (the shelves), `GET /api/library/list?path=` (one folder), `GET /api/library/file?path=` (one file),
`POST /api/library/resolve` with `{ refs, from }` (where the paths a page names lead),
`GET /api/library/search?q=` (search),
`GET /api/library/plan?path=` (a plan at a glance); `GET /api/plane/status`, `/api/plane/rooms`, `/api/plane/threads`.
Paths are `home/<path in the home>` or `house/<path in the runtime>`. Signed-in only.

## CHANGE LOG

- 2026-12-11 — written with the Library over the home (plan 259 §15.13, §15.14).
- 2026-12-12 — the start page, and paths in a page that open in the Library.
- 2026-12-12 — search over titles, paths and text.
- 2026-12-12 — a plan at a glance: status, change log, threads and pull requests.
- 2026-12-12 — Rooms and Threads in the sidebar.
- 2026-12-12 — access said on the page, read on every request, failing closed.
- 2026-12-12 — the canary and Gróa's faults on the shelves; heavy lanes and models on the house page.
- 2026-12-12 — the to-do ledger as a shelf (plan 396 rank 6).
- 2026-12-12 — past conversations in the Library's search (plan 396 rank 7).
