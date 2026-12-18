# setup.sh's agent slug is UTF-8 whatever the caller's locale

**What was wrong.** `setup.sh` made the agent's slug from the display name with
`iconv -f utf-8 -t ascii//TRANSLIT` under the caller's locale. With a UTF-8 locale "Vár" became
`var` → the real engine home (`nanna`); from a service or an ssh shell with no `LANG` it became
`v-r`, a second engine home with its own default port (8642 instead of 8649), and the managed
`.env` block then failed `--check` ("HERMES_URL must be her home's gateway, port 8649") — the app
center showed bilskirnir red on machines where it was healthy from the desktop.

**What changed.** The slug's `iconv` runs with `LC_ALL=C.UTF-8`, so the slug and the engine home
are the same from every caller.

**Proof.** `printf '%s' "Vár" | LC_ALL=C.UTF-8 iconv -f utf-8 -t ascii//TRANSLIT` → `Var`;
`cssh heimdall` apps.sh check bilskirnir green with and without LANG.
