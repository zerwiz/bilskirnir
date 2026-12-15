#!/usr/bin/env bash
# skydive-core-sync.sh — Vár's computer-use core is Rödd's, byte for byte (never a second copy).
#
#   scripts/skydive-core-sync.sh --check                 # every file here equals its recorded hash (exit 0 or 1)
#   scripts/skydive-core-sync.sh seat <rodd checkout>    # copy skydive/core/ from Rödd, then record its commit and hashes
#
# Rödd (github.com/zerwiz/rodd) owns skydive/core/. The copy lives in skydive-core/ with a VENDORED manifest that
# names Rödd's commit and the sha256 of each file, the way Ymir seats its gate pack here. Never edit a copy:
# change it in Rödd, then seat it again.
set -eu
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$HERE/skydive-core"
MAN="$DIR/VENDORED"
case "${1:-}" in
  --check)
    [ -r "$MAN" ] || { echo "no manifest: $MAN"; exit 1; }
    bad=0
    while read -r sum name; do
      [ -n "$name" ] || continue
      if [ ! -f "$DIR/$name" ] || [ "$(sha256sum "$DIR/$name" | cut -d' ' -f1)" != "$sum" ]; then echo "differs from Rödd's: $name"; bad=1; fi
    done < <(sed -n '/^files:/,$p' "$MAN" | tail -n +2 | sed 's/^ *//')
    for f in "$DIR"/*.mjs "$DIR"/PROTOCOL.md; do
      grep -q " $(basename "$f")\$" "$MAN" || { echo "not in the manifest: $(basename "$f")"; bad=1; }
    done
    [ "$bad" = 0 ] && echo "skydive-core: the same as Rödd's" ; exit "$bad" ;;
  seat)
    SRC="${2:?the Rödd checkout}"; [ -d "$SRC/skydive/core" ] || { echo "no skydive/core in $SRC"; exit 1; }
    ref="$(git -C "$SRC" rev-parse HEAD)"
    mkdir -p "$DIR"; rm -f "$DIR"/*.mjs "$DIR"/PROTOCOL.md
    cp "$SRC"/skydive/core/*.mjs "$SRC"/skydive/core/PROTOCOL.md "$DIR"/
    {
      echo "# VENDORED — Rödd's computer-use core in this repository, byte for byte."
      echo "#"
      echo "# Rödd owns these files (skydive/core/ in zerwiz/rodd). Vár drives the shared computer through them, so the"
      echo "# walls, the yes and the stop are the same as Rödd's Skydive. Never edit a copy: change it in Rödd, then"
      echo "#   scripts/skydive-core-sync.sh seat <a Rödd checkout>"
      echo "# 'scripts/skydive-core-sync.sh --check' (the tests) fails when a copy differs from its recorded hash."
      echo "rodd_ref: $ref"
      echo "files:"
      for f in "$DIR"/*.mjs "$DIR"/PROTOCOL.md; do echo "  $(sha256sum "$f" | cut -d' ' -f1) $(basename "$f")"; done
    } > "$MAN"
    echo "seated from $ref" ;;
  *) sed -n 2,9p "$0"; exit 2 ;;
esac
