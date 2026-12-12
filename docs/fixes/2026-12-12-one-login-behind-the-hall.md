## sign-in · 2026-12-12 — one login behind the hall, and Google's door never a 500

### Why
The public address answered 500 at `/api/auth/google/start`. Measured on the heart: the route called Composio
(`startGoogleLogin`) with a five-character placeholder for `COMPOSIO_API_KEY`; Composio answered 401 *Invalid API key
format*, and nothing caught it. It should not have been asked at all: the address sits behind Gimlé's hall login (its
proxy authenticates with the hall, copies `Remote-User`, `Remote-Groups`, `Remote-Name` and `Remote-Email`, and
reverse-proxies to this server on loopback), so the person is already known.

### What changed
- **One login** (`server/src/lib/hall-login.ts`, `/api/auth/me`): a request that comes through the hall's proxy (the
  socket is loopback and the request carries the proxy's forwarding mark) and names a person in `Remote-Email` (or an
  address in `Remote-User`) is signed in as that person, with `Remote-Name` as the name for a new one; the operator when
  the address is `LOCAL_OPERATOR`'s. The hall wins over an older session of someone else in the same browser. A
  request straight to the port, without the forwarding mark, is the machine itself and its `Remote-*` headers are
  ignored. Someone `ALLOWED_EMAILS` does not let in is told so in words. `HALL_LOGIN=0` turns the road off. This is
  the trust Gimlé's desk and Valaskjálf give `Remote-User`; another program on the same machine that forges both the
  mark and the headers is not told apart (a shared secret from the proxy would close that).
- **The Google button** is offered only where Google through Composio is really set up (a key of at least 16
  characters, not refused since the server started), and never when the hall has named the person.
- **`/api/auth/google/start` never answers 500**: a missing or placeholder key is not sent to Composio at all; a key
  Composio refuses is remembered; either way the browser goes back to `/?login=unavailable`, and the sign-in page says
  *Google sign-in through Composio is not set up on this hall*, in the house's cloth (`signin-note.css`, tokens only).
- This branch carries the gate pack's re-seat from #32 (the same commit), so it can go green and merge alone.

### Proof
- Reproduced on `main` before the fix: `/api/auth/google/start` with a five-character key → 500.
- `server/test/hall-login.test.ts` (4): the headers believed only from the loopback proxy with its mark; the operator
  and a guest signed in by the hall, the hall winning over an older session, a forged header without the mark
  ignored, nobody named → nobody seated; a person the hall names but `ALLOWED_EMAILS` refuses is told why; `HALL_LOGIN=0`;
  a placeholder key never reaches Composio and redirects, a key a stand-in Composio refuses (401, as on the heart)
  redirects and takes the button away. With walls, phone, hall and doors: 13 pass.
- `tests/hall-login-screens.mjs`: Chromium over DevTools at 1440 and 390 px — the sign-in page with no identity and
  at `/?login=unavailable` (the sentence, no Google button), and a hall-named visit straight into the hall; no page
  or console error, AA contrast, no sideways scroll.
