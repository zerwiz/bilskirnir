# The Docs panel

The Docs panel is where you and an agent make something together while you watch. It opens from **Docs** in the
chat's header: beside the chat on a wide screen, over it on a tablet, a whole screen on a phone.

## What you can do

- **Open a file of the house.** "Open a file" lists the shelves of the Library (plans, docs, runbooks, the
  repository's pages). A file opens in place. If it changes on disk, the next time you open it the change is a new
  version.
- **Make a new one.** "New" asks for a name and a kind: a document (Markdown), a page (HTML), a drawing (SVG), a
  diagram (Mermaid), an app (React) or code.
- **Ask an agent.** Say "open the APK runbook" or "write a short document about signing". The agent uses the same
  panel: you see the document open, then each change written in, lit behind the text, with its one-line note
  ("adding a section about signing") under it.
- **Change it yourself.** A Markdown document has source and preview side by side. Your typing makes one version, not
  one for every key.
- **Undo.** "Undo that" (the button, or the words said in a call) restores the version before the last change. The
  history is kept: pick any version and restore it.
- **Save.** "Save to the house" writes a document of the home's docs or plans back through the home's own door and
  adds a line to its CHANGE LOG. The vault and the repository are out of reach; a repository document goes on a
  branch.

## Artifacts

A page, drawing, diagram or app is drawn in a locked frame. It cannot read your session, the page around it or any
door of the house, and it cannot reach the network. It can keep its own values (`window.storage`, personal or
shared with the document) and ask your agent's model one question at a time (`window.claude.complete(prompt)`, whether the agent runs on Hermes or on pi); the
panel answers those for it, with your session, and no key is ever in the page.

## Words that work the panel in a call

A whole short line only: "undo that", "save", "stop", "show me". Anything longer is speech for the agent, as
before.

## CHANGE LOG

- 2026-12-15 — hœnir (heimdall), plan 452: written with the feature. Source: plan 452.
- 2026-12-25 — plan452-build worker (heimdall): an artifact's question now also reaches an agent on pi. Source: plan 452 build errand.
