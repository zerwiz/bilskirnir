#!/usr/bin/env bash
# cloth-sync.sh — keep the house cloth in step with Ymir. Never edit a copy here: change it in Ymir, then update.
#
#   cloth-sync.sh --check [--strict]   every file VENDORED lists equals its recorded sum, and equals Ymir's file at
#                                      ymir_ref when Ymir can be read; --strict fails when Ymir cannot be read
#   cloth-sync.sh --behind [<ref>]     every file equals Ymir's at <ref> (default: main)
#   cloth-sync.sh --update <commit>    copy the files from a local Ymir checkout at <commit>, record commit and sums
#
# The cloth is Ymir's design system (github.com/zerwiz/ymir, midgard/design-system: tokens.css, ember.js, the icons,
# the mark). VENDORED beside this script names the Ymir commit (ymir_ref), the folder in Ymir (from:) and each file
# with its sha256. This script is the same text in every repository that wears the cloth.
#
# Where Ymir is read from, in order: $YMIR_SRC (a checkout), $HOME/ymir, $HOME/ymir-runtime, then the public
# repository over https (raw.githubusercontent.com); CLOTH_OFFLINE=1 skips the network (the sums are still checked).
#
# Exit: 0 in step · 1 a copy differs, is missing or is behind · 2 usage, or Ymir cannot be read under --strict.
set -uo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LEDGER="$DIR/VENDORED"
YMIR_REPO="${YMIR_CLOTH_UPSTREAM:-zerwiz/ymir}"
[ -r "$LEDGER" ] || { printf 'error: %s is missing\n' "$LEDGER" >&2; exit 2; }

ref_of()  { awk '/^ymir_ref:/ {print $2; exit}' "$LEDGER"; }
from_of() { awk '/^from:/ {print $2; exit}' "$LEDGER"; }
entries() { awk '/^files:/ {l=1; next} /^[^ #]/ {l=0} l && /^  [^ ]/ {print $1 "\t" $2}' "$LEDGER"; }
sum_of()  { sha256sum "$1" 2>/dev/null | cut -d' ' -f1; }

ymir_checkout_with() {
  local ref="$1" c
  for c in "${YMIR_SRC:-}" "$HOME/ymir" "$HOME/ymir-runtime"; do
    [ -n "$c" ] && [ -d "$c" ] || continue
    git -C "$c" cat-file -e "$ref^{commit}" 2>/dev/null && { printf '%s' "$c"; return 0; }
  done
  return 1
}

NO_ROAD=0   # set after the first failed read over https, so one dead road costs one timeout, not one per file
read_ymir_file() {  # <ref> <path> -> stdout
  local ref="$1" path="$2" c
  if c="$(ymir_checkout_with "$ref")"; then git -C "$c" show "$ref:$path"; return; fi
  [ "$NO_ROAD" = 0 ] && [ "${CLOTH_OFFLINE:-0}" != 1 ] || return 1
  curl -fsSL --connect-timeout 10 --max-time 30 --retry 2 "https://raw.githubusercontent.com/$YMIR_REPO/$ref/$path" \
    || { NO_ROAD=1; return 1; }
}

compare() {  # <ref> <mode: check|behind> <strict 0|1>
  local ref="$1" mode="$2" strict="$3" from here sum there bad=0 n=0 unread=0 tmp
  from="$(from_of)"; tmp="$(mktemp)"; trap 'rm -f "$tmp"' RETURN
  printf 'cloth_sync[%s]{file,verdict}:\n' "$(entries | wc -l | tr -d ' ')"
  while IFS=$'\t' read -r here sum; do
    n=$((n + 1)); there="$from/$here"
    if [ ! -f "$DIR/$here" ]; then printf '  "%s","MISSING here"\n' "$here"; bad=1; continue; fi
    if [ "$mode" = check ] && [ "$(sum_of "$DIR/$here")" != "$sum" ]; then
      printf '  "%s","EDITED here — its sum is not the one recorded; change it in Ymir, then update"\n' "$here"; bad=1; continue
    fi
    if ! read_ymir_file "$ref" "$there" > "$tmp" 2>/dev/null; then
      if [ "$mode" = behind ]; then printf '  "%s","not on Ymir %s"\n' "$here" "$ref"; bad=1; continue; fi
      printf '  "%s","sum same; Ymir not readable at %s"\n' "$here" "${ref:0:12}"; unread=1; continue
    fi
    if cmp -s "$tmp" "$DIR/$here"; then printf '  "%s","same"\n' "$here"
    elif [ "$mode" = behind ]; then printf '  "%s","BEHIND Ymir %s — update: cloth-sync.sh --update <commit>"\n' "$here" "$ref"; bad=1
    else printf '  "%s","DIFFERS from Ymir — change it in Ymir, then update"\n' "$here"; bad=1; fi
  done < <(entries)
  [ "$bad" = 0 ] || return 1
  if [ "$unread" = 1 ]; then
    printf 'verdict: %s files match their recorded sums; Ymir could not be read, so not compared with it\n' "$n"
    [ "$strict" = 1 ] && return 2
    return 0
  fi
  printf 'verdict: %s files in step with Ymir %s\n' "$n" "${ref:0:12}"
}

case "${1:-}" in
  --check)
    sha="$(ref_of)"; [ -n "$sha" ] || { printf 'error: VENDORED names no ymir_ref\n' >&2; exit 2; }
    strict=0; [ "${2:-}" = --strict ] && strict=1
    compare "$sha" check "$strict"; exit $? ;;
  --behind)
    compare "${2:-main}" behind 0; exit $? ;;
  --update)
    sha="${2:-}"; [ -n "$sha" ] || { printf 'error: --update needs a Ymir commit\n' >&2; exit 2; }
    c="$(ymir_checkout_with "$sha")" || { printf 'error: no local Ymir checkout has %s (set YMIR_SRC)\n' "$sha" >&2; exit 2; }
    full="$(git -C "$c" rev-parse "$sha^{commit}")"; from="$(from_of)"; new="$(mktemp)"
    awk '/^files:/ {print; exit} {print}' "$LEDGER" | sed "s|^ymir_ref:.*|ymir_ref: $full|" > "$new"
    while IFS=$'\t' read -r here _; do
      mkdir -p "$DIR/$(dirname "$here")"
      git -C "$c" show "$full:$from/$here" > "$DIR/$here" || { rm -f "$new"; exit 2; }
      printf '  %s  %s\n' "$here" "$(sum_of "$DIR/$here")" >> "$new"
    done < <(entries)
    mv "$new" "$LEDGER"
    printf 'cloth-sync: copied from Ymir %s — run the tests, then commit VENDORED with the copies\n' "${full:0:12}"
    exit 0 ;;
  *) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
