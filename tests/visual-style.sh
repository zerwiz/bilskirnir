#!/usr/bin/env bash
# visual-style.sh — the inline visuals wear the cloth: no colour or font name is written in their files, only tokens.
# Hex colours, colour functions, font names and pixel font sizes are refused in web/src/styles/visual.css and in the frame's own style
# inside web/src/components/Visual.tsx. Exit 0 clean, 1 with the lines that break it.
set -u
ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
bad=0
for f in web/src/styles/visual.css web/src/components/Visual.tsx web/src/styles/draft.css web/src/styles/files.css web/src/styles/preview.css; do
  hits=$(grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(|\b(Georgia|Arial|Helvetica|Cormorant|Newsreader|IBM Plex|serif|sans-serif|monospace)\b' "$ROOT/$f" | grep -v '^\s*[0-9]*:\s*//' || true)
  if [ -n "$hits" ]; then printf 'raw style in %s:\n%s\n' "$f" "$hits"; bad=1; fi
  # sizes come from the cloth's type steps (--ymir-s-*), never a pixel font size
  sizes=$(grep -nE 'font-size: ?[0-9.]+px' "$ROOT/$f" || true)
  if [ -n "$sizes" ]; then printf 'pixel font size in %s (use the cloth steps --ymir-s-*):\n%s\n' "$f" "$sizes"; bad=1; fi
done
[ "$bad" = 0 ] && echo "visual-style: ok — only the cloth's tokens"
exit "$bad"
