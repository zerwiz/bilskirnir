#!/usr/bin/env bash
# no-nanna.sh — the assistant is Vár (the Allfather, 2026-12-15: "Nanna should have changed name").
# No string the user sees may say Nanna: the README, the docs, the page, the server's words, the launcher entry,
# the start and setup say-lines. History (docs/fixes, the gate allow-list, the third-party table of a past
# commit subject) and lower-case code identifiers (the engine folder "nanna", the character id) are not shown.
#   bash tests/no-nanna.sh
set -euo pipefail
cd "$(dirname "$0")/.."
bad=0
mapfile -t files < <(git ls-files README.md app.yaml install.sh setup.sh start.sh docs electron house server/src web/src web/scripts THIRD_PARTY_NOTICES.md \
  | grep -vE '^docs/fixes/|characters\.gen\.ts$' | grep -vE '\.(png|jpg|jpeg|gif|svg|ico|woff2?)$')
for f in "${files[@]}"; do
  [ -f "$f" ] || continue
  # capital N, or a shown name: lower-case identifiers (engines/nanna, id 'nanna') are code, and a legacy-id line says so
  if grep -n 'Nanna' "$f" | grep -v 'legacy-id'; then echo "  ^ a shown name in $f says Nanna — it is Vár"; bad=1; fi
done
# the generated character table too: its shown names
if grep -o '"name":"Nanna[^"]*"' web/src/avatar/characters.gen.ts; then echo "  ^ characters.gen.ts shows Nanna"; bad=1; fi
[ $bad -eq 0 ] && echo "no-nanna: ${#files[@]} file(s) say Vár, never Nanna"
exit $bad
