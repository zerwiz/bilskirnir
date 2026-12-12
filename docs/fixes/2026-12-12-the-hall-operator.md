## sign-in · 2026-12-12 — the hall's operator is the operator, not a new user

### Why
After #33 was deployed on the heart, a gap showed. The heart's `LOCAL_OPERATOR` is a no-dot local address, so #33's
address check never matched it, and it is not what the hall hands over anyway. Through the hall, `Remote-User` is the
operator's hall login and `Remote-Email` is their own mailbox. #33 would have made a new, empty user from that
mailbox, not the operator with their agents and conversations.

### What changed
- **`HALL_OPERATOR`** (comma-separated hall logins and/or addresses, any case, read from the `.env` the app starts
  with): a hall identity whose `Remote-User` or `Remote-Email` matches an entry, or whose address is `LOCAL_OPERATOR`'s
  own, is signed in as the `LOCAL_OPERATOR` user. It is never a new user.
- **No `LOCAL_OPERATOR`:** with `HALL_OPERATOR` set and `LOCAL_OPERATOR` empty, the sign-in is refused with a sentence
  that says so.
- **Logins:** the hall's login is carried along with the address. A login with no address that is not the operator is
  refused in words, rather than passed over in silence.
- **Address check:** it accepts `LOCAL_OPERATOR`'s own form (`name@host`, no dot needed).
- **Sessions:** a browser already signed in as the person the hall names keeps its session.
- **Docs:** the README has a section *Behind Gimlé's hall*, and `.env.example` names `LOCAL_OPERATOR`, `HALL_OPERATOR`
  and `HALL_LOGIN`.

### Proof
`server/test/hall-login.test.ts` (6 pass), with the heart's shapes, invented: `LOCAL_OPERATOR` a no-dot local
address, `HALL_OPERATOR` the hall login plus another address, and the hall handing over its login and a
mailbox-style address.
- The hall's operator is the same user the machine seats, with the same agents and the same conversation.
- An address in the list, with another login, is still the operator.
- `LOCAL_OPERATOR`'s own address handed over is the operator.
- An existing operator session is kept.
- Someone not listed is their own user.
- A bare login is refused.
- No user is ever made for the operator's mailbox.
- With no `LOCAL_OPERATOR`, the refusal names it.
