#!/usr/bin/env bash
# no-raw-style.sh — the house cloth law (plan 259 §15.15, zerwiz/ymir docs/design.md): the Library's screens name
# colours, faces and fonts only through tokens. Fails on a hex colour, rgb()/hsl(), or a font name at a call site.
#   bash tests/no-raw-style.sh [files…]   (default: the Library's stylesheet and components)
set -euo pipefail
cd "$(dirname "$0")/.."
files=("$@")
[ ${#files[@]} -gt 0 ] || mapfile -t files < <(ls web/src/styles/library.css web/src/styles/plane.css web/src/components/library/*.tsx web/src/components/plane/*.tsx web/src/components/config/Island.tsx 2>/dev/null)
bad=0
for f in "${files[@]}"; do
  # a hex colour (#abc, #aabbcc, #aabbccdd), outside an id-like word
  if grep -nE '(^|[^&A-Za-z0-9_-])#[0-9A-Fa-f]{3}([0-9A-Fa-f]{1,5})?\b' "$f" | grep -vE '^\s*[0-9]+:\s*(//|/\*|\*)'; then echo "  ^ a raw colour in $f"; bad=1; fi
  if grep -nE '\b(rgba?|hsla?)\(' "$f"; then echo "  ^ a raw colour in $f"; bad=1; fi
  if grep -nP "font-family:\s*+(?!var\()|fontFamily:\s*['\"]" "$f"; then echo "  ^ a font named at a call site in $f (use var(--ymir-font-*))"; bad=1; fi
  if grep -nE "\b(Cormorant|Newsreader|Plex|Georgia|Helvetica|Arial|Inter)\b" "$f" | grep -v '^\s*[0-9]*:\s*/\*'; then echo "  ^ a font name in $f"; bad=1; fi
done
[ $bad -eq 0 ] && echo "no-raw-style: ${#files[@]} file(s) wear only tokens"
exit $bad
