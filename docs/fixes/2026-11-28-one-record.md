## one record · 2026-11-28 — the home's to-do beside the errands, and Gimlé to read

### Why
The hall kept its errands in its own database while the home's to-do lived elsewhere.

### What changed
- **Errands** shows the home's open to-do under the hall's own errands: from the board through
  `bin/records/todo.sh list --json`, else from the home's list file. Read-only; no copy is stored.
- Agents get a `gimle` tool door where the seat holds its own token for the engine (`~/.config/gimle`), with
  **reading tools only**. No token enters a config. A `gimle` entry the user already set is kept as it is.

### Proof
`server/test/one-record.test.ts`.
