# Your calls: every decision only the operator can make, in one page

**Problem.** Decisions that only the operator can make were spread over the masterplan, the problem register, the
decisions ledger, plans and council audits. Some lived only in a chat. No page said what was waiting.

**Fix.** The hall has a page, **Your calls** (`#calls`), and `/api/calls` behind it (`server/src/calls.ts`).

- It reads four sources from the home: `call[n]{…}` tables (masterplan, plans, council audits), problem-register rows
  owned by the operator, open ledger decisions (`state/D-*.decision`), and items under "For the Allfather" or
  "Questions for the Allfather" headings of plans that are not closed.
- Each call shows the question, its options with the recommended one marked, what it blocks and its source. A tap
  picks and a second tap sends.
- The answer is written back to the source (the row's state, the file's CHANGE LOG, or `bin/agents/decision.sh`),
  committed through `bin/vault/home-sync.sh`, and told to the arm with `bin/voice/rodd-arm.sh tell`. A step that
  fails is said on the page.
- Only the operator may read or answer. The answer door takes JSON from the hall's own origin only.
- Agents have a read-only `my_calls` tool (chat and voice) for "what is waiting on me".

**A call table.** One row is one call; `options` are split by `|`, and `ref` names the register ids (or
`sec:<file name>`) the row speaks for, so nothing is listed twice.

```
call[1]{id,question,options,recommend,blocks,ref,from,machine,state,answer}:
  "C-001","Paint the door blue or green?","Blue|Green","Green — it matches","the door","","the demo list","","open",""
```

**Proof.** `server/test/calls.test.ts`: invented home and stand-in doors.
