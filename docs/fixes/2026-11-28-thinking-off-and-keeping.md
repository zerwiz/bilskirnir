## thinking and keeping · 2026-11-28 — thinking off for one conversation, and a conversation as a file

### Why
Thinking effort could be lowered per agent, never switched off, and never for one conversation. A conversation could
not be taken out of the hall.

### What changed
- The composer has a *Thinking on / off* switch for the open conversation. Off sends
  `model_options.reasoning = {enabled: false}` in the run; a new conversation starts with the agent's own effort. The
  older `/v1/responses` road now sends the same nested setting.
- In *Past conversations*, an open conversation (the current one too) has *Export as a file*: Markdown with the words,
  the steps by name and the cards. Tool arguments and results are left out.
- *Remember in the well* writes one line about it through `bin/records/mimir.sh observe`, only when tapped. It passes
  the well's gate with `--force`, because the user asked for that line.

### Proof
`server/test/thinking-and-keeping.test.ts`, against a stand-in engine and well.
