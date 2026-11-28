## doors · 2026-11-28 — the hall says which doors of the house answer

### Why
When a door was down, an agent's tools simply vanished.

### What changed
`GET /api/doors` and the page **Doors** list the first agent's engine, the house's hands, the record gateway, the
calendar, the voice engine, the speaking voice, the approval bell, Gimlé and Composio. Each says *up*, *down*,
*not set up* or *set up, not asked* (a door this page cannot ask without using it), what it gives, and the command that
raises or checks it. The page changes nothing.

### Proof
`server/test/doors.test.ts`: stopped hands read *down* with the reason and *up* when they answer.
