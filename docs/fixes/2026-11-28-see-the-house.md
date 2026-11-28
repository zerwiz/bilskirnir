## the house page · 2026-11-28 — the hall sees the seats and the arm

### Why
The hall showed nothing of the house around it: no seat, no arm.

### What changed
`GET /api/hall` (signed in only) runs `bin/seat/seats.sh brief` and `bin/voice/rodd-arm.sh who` from the Ymir runtime
and answers with their rows. The page **The house** shows them and refreshes every 15 s. Nothing is stored. A door that
is absent or silent is named with its reason. The arm's state folder, queue and room paths stay on the server.

### Proof
`server/test/hall.test.ts`, with stand-in doors: seat for seat, a vacant arm, and no Ymir at all.
