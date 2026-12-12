#!/usr/bin/env bash
# style-guard.sh test — no new colour, font family or pixel font size outside the house cloth's tokens (plan 259 §15.15).
#   1 · the tree as committed is clean against its baseline (the debt may only shrink)
#   2 · a planted hex, rgba(), font family, px size and font shorthand are each refused with file and line
#   3 · tokens, a pull-request number and an allowed line pass
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GUARD="$ROOT/scripts/style-guard.py"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass=0; fail=0
ok()  { pass=$((pass+1)); printf 'ok   %s\n' "$1"; }
bad() { fail=$((fail+1)); printf 'FAIL %s\n' "$1"; }

out="$(cd "$ROOT" && python3 "$GUARD" --baseline scripts/style-guard.baseline.tsv --skip web/src/house-design web/src house electron public)"; rc=$?
[ "$rc" = 0 ] && ok "the committed tree has nothing new" || { bad "the committed tree (rc $rc)"; printf '%s\n' "$out" | tail -8; }

mkdir "$T/p"
printf '.a{color:#c9973f}\n' > "$T/p/hex.css"
printf '.a{background:rgba(201,151,79,.14)}\n' > "$T/p/rgba.css"
printf '.a{font-family:"Cormorant",Georgia,serif}\n' > "$T/p/font.css"
printf '.a{font-size:13px}\n' > "$T/p/px.css"
printf 'const s = { fontFamily: "IBM Plex Mono, monospace", fontSize: 12 };\n' > "$T/p/inline.tsx"
out="$(python3 "$GUARD" "$T/p")"; rc=$?
for want in "hex.css:1: hex:" "rgba.css:1: colour-fn:" "font.css:1: font:" "px.css:1: px-font:" "inline.tsx:1: font:" "inline.tsx:1: px-font:"; do
  [ "$rc" = 1 ] && grep -qF "$want" <<<"$out" && ok "refused: $want" || bad "not refused: $want"
done

mkdir "$T/c"
printf '.a{color:var(--ymir-text-0);font:var(--ymir-s-body) var(--ymir-font-body)}\n/* see pull request #1043 */\n.b{color:#000} /* style-guard: allow — print ink */\n' > "$T/c/ok.css"
python3 "$GUARD" "$T/c" >/dev/null && ok "tokens, a PR number and an allowed line pass" || bad "clean file refused"

printf '%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" = 0 ]
