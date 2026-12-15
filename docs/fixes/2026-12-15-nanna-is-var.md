# The assistant is Vár, not Nanna (P-number in the ymir problem register)

**What was wrong.** The Allfather renamed Rödd's voice Vár, but Bilskirnir still showed Nanna: the shipped default
name in `house/house.py`, the chat headers and "Couldn't wake Nanna's computer" (both read the bot's name), the
start and setup say-lines, the README and docs, the launcher keywords and the character table.

**What changed.** The shipped assistant is **Vár**. `setup.sh` already rewrites the primary bot's name from the roster
on every start, so a hall that had Nanna now shows Vár without a migration. Her engine home stays where it is: an
install with `data/engines/nanna` keeps that folder as her path (her memory lives there), only the shown name changed.
Code identifiers (`engines/nanna`, the character id `nanna`, `hall-merge.py`) are unchanged on purpose.

**Test.** `tests/no-nanna.sh` fails when any shown string (README, docs, page, server, launcher, say-lines, character
names) says Nanna; it runs in CI beside `house-parts.sh`.
