# The desktop app can open the hall's live page

**What was wrong.** The desktop app could only open the hall it raised on its own seat. A person using the shared,
signed-in hall had no app for it.

**What changed.** A seat that names a hall in `~/.config/bilskirnir/desktop.properties` gets a window over that page.
`start.sh` then starts no gateway and no server. The sign-in is kept on disk. The hall module (`electron/hall.js`)
is the same file Rödd carries. Without the settings file, nothing changes.

**Proof.** `node tests/hall.test.mjs`.
