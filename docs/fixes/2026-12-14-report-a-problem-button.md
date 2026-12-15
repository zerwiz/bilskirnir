# Report a problem

A floating ⚑ button on the right edge of every page. It takes a few words and files them as one row in the house's
problem register, then wakes the arm holder.

- Component: `web/public/report-problem.js` and `.css` (the same script as in Valaskjálf and the Gimlé desk).
- Server: `POST /api/report` (`server/src/routes-report.ts`). Only the signed-in operator, only from the hall's own page.
- Needs a Ymir runtime with `bin/records/report-problem.sh`. Without it the button says so and keeps the words.
- Test: `server/test/report.test.ts`.
