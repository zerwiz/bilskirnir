#!/usr/bin/env bash
# cloth-sync.sh test — the house cloth in web/src/house-design is Ymir's, byte for byte (plan 259 §15.15).
#   1 · the committed copy is in step (its sums, and Ymir at ymir_ref when Ymir can be read)
#   2 · a copy edited here is refused by name
#   3 · a file the ledger names but the folder lacks is refused as MISSING
# Copies are made in a temp folder; the network is never asked for them (CLOTH_OFFLINE=1).
set -u
CLOTH="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/web/src/house-design"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass=0; fail=0
ok()  { pass=$((pass+1)); printf 'ok   %s\n' "$1"; }
bad() { fail=$((fail+1)); printf 'FAIL %s\n' "$1"; }

out="$(bash "$CLOTH/cloth-sync.sh" --check)"; rc=$?
[ "$rc" = 0 ] && grep -q '^verdict:' <<<"$out" && ok "the committed copy is in step" || { bad "the committed copy (rc $rc)"; printf '%s\n' "$out" | tail -5; }

cp -r "$CLOTH" "$T/cloth"; printf '\n:root{--ymir-bg-0:#000}\n' >> "$T/cloth/tokens.css"
out="$(CLOTH_OFFLINE=1 YMIR_SRC= bash "$T/cloth/cloth-sync.sh" --check)"; rc=$?
[ "$rc" = 1 ] && grep -q '"tokens.css","EDITED here' <<<"$out" && ok "an edited copy is refused" || bad "edited copy (rc $rc)"

cp "$CLOTH/tokens.css" "$T/cloth/tokens.css"; rm "$T/cloth/ember.js"
out="$(CLOTH_OFFLINE=1 YMIR_SRC= bash "$T/cloth/cloth-sync.sh" --check)"; rc=$?
[ "$rc" = 1 ] && grep -q '"ember.js","MISSING here"' <<<"$out" && ok "a missing file is refused" || bad "missing file (rc $rc)"

printf '%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" = 0 ]
