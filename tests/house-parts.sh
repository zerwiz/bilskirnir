#!/usr/bin/env bash
# house-parts.sh test — the shared parts (web/src/components/house/) wear the cloth and keep their promises (plan 259 §15.15).
#   1 · the parts and their stylesheet write no colour, font family or pixel font size (style guard, no baseline)
#   2 · every state has its words: an unknown is "unknown", never 0; off is by choice; down names the road
#   3 · the tabs are a real tablist (arrow keys, Home, End); a button carries aria-busy and a status line
#   4 · the gallery is mounted at ?gallery
# The behaviour itself is proven in a real browser on each PR (screenshots, axe, contrast, keyboard).
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
P="$ROOT/web/src/components/house/HouseParts.tsx"
pass=0; fail=0
ok()  { pass=$((pass+1)); printf 'ok   %s\n' "$1"; }
bad() { fail=$((fail+1)); printf 'FAIL %s\n' "$1"; }
has() { grep -qF -- "$2" "$1"; }

if [ -f "$ROOT/scripts/style-guard.py" ]; then
  python3 "$ROOT/scripts/style-guard.py" "$ROOT/web/src/components/house" "$ROOT/web/src/styles/house-parts.css" >/dev/null \
    && ok "the parts write no colour, font or pixel size" || bad "the style guard refused the parts"
else
  printf 'skip the style guard is not on this branch yet (#15)\n'
fi
has "$P" "if (seconds == null || Number.isNaN(seconds)) return 'unknown';" && ok "an unmeasured age is unknown" || bad "age"
has "$P" "needs == null ? 'unknown' : needs" && ok "Needs you with no count is unknown" || bad "needs"
has "$P" "off: ['–', 'off, by your choice', 'off']" && ok "off is by choice, in its own tone" || bad "off"
has "$P" "Not answering: {road || 'the source'}." && ok "down names the road" || bad "down"
has "$P" "Not set: <code>{value || 'a value'}</code>." && ok "not set names the value" || bad "unset"
has "$P" "e.key === 'ArrowRight'" && has "$P" "e.key === 'Home'" && has "$P" 'role="tablist"' && ok "the tabs are a real tablist" || bad "tabs"
has "$P" "aria-busy={phase === 'busy' || undefined}" && has "$P" 'role="status" aria-live="polite"' && ok "a button says busy and its outcome" || bad "button"
has "$ROOT/web/src/main.tsx" "has('gallery') ? <HouseGallery /> : <App />" && ok "the gallery is mounted at ?gallery" || bad "gallery"

printf '%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" = 0 ]
