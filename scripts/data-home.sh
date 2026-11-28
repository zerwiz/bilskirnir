#!/usr/bin/env bash
# data-home.sh — Bilskirnir's state lives in ONE place per user, never inside a checkout (plan 275 S5).
#
# WHY (measured 2026-11-12): the hall kept its database, agents, engines, desk and `.env` under
# apps/bilskirnir/ of whichever checkout ran it. When the launcher moved to the pinned runtime, the icon opened a
# second, empty hall — the operator's agents and conversations were still in the working tree's copy.
#
#   apps/bilskirnir/scripts/data-home.sh [--check]
#
# The home is BILSKIRNIR_DATA_HOME, else $YMIR_HOME/bilskirnir (RULES/04), else the XDG data folder. It holds `data/` and
# `.env`; the checkout gets two links. Nothing is ever deleted:
#   · no home yet, the checkout has real state  → the state MOVES into the home, then is linked
#   · a home exists, the checkout has its own   → the checkout's copy is set aside as <name>.aside-<stamp>, then linked
#   · already linked                             → nothing to do
# --check prints `linked` (exit 0) or what would change (exit 1), and changes nothing.
set -u
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# RULES/04: private data lives in the user's home (YMIR_HOME), never in the public tree and never beside it —
# the house's precedent is Smíðja's databases in $YMIR_HOME/smidja/, ignored by the home's git like this one.
# The XDG folder is only the fallback for a machine with no Ymir home at all.
#
# The home MUST come out the same however the hall is opened (2026-11-28). An installed release sits outside any Ymir
# tree, and a start from the launcher carries no YMIR_HOME: the home was then taken from the XDG folder, the release
# was relinked to an empty hall, and every chat and memory seemed gone, until a start from a terminal brought them
# back. The home is now asked of the one resolver (scripts/ymir-root.sh: YMIR_HOME, the recorded choice, the default).
_yh=""
if [ -r "$APP/scripts/ymir-root.sh" ] && . "$APP/scripts/ymir-root.sh"; then bilskirnir_home_root _yh 2>/dev/null; fi
[ -n "$_yh" ] || _yh="${YMIR_HOME:-}"
# a default that is not there means this machine has no Ymir home; a home the user named is taken at their word
[ -n "${YMIR_HOME:-}" ] || [ -d "$_yh" ] || _yh=""
XDG_HALL="${XDG_DATA_HOME:-$HOME/.local/share}/ymir/bilskirnir"
HOME_DIR="${BILSKIRNIR_DATA_HOME:-${_yh:+$_yh/bilskirnir}}"
HOME_DIR="${HOME_DIR:-$XDG_HALL}"
STAMP="$(date +%Y%m%d-%H%M%S)"

# With no home yet, the REAL hall is chosen, not whichever checkout runs first: every Bilskirnir checkout on this
# machine is a candidate (this one, the main tree, the pinned runtime), and the one with the largest database —
# the most agents and conversations — donates its state. The others set theirs aside when they run.
donor="$APP"
if [ ! -e "$HOME_DIR/data" ]; then
  best=0
  # every Ymir root this machine knows: the harness root record lists the working tree AND the pin, so a pin started
  # first still finds the real hall in the working tree (measured 2026-11-12: the main-tree resolver answers the pin
  # for itself, so the working tree was never a candidate)
  roots=""
  [ -r "$HOME/.pi/agent/extensions/.ymir-root" ] && while IFS= read -r r; do
    [ -n "$r" ] && [ -d "$r/apps/bilskirnir" ] && roots="$roots $r/apps/bilskirnir"
  done < "$HOME/.pi/agent/extensions/.ymir-root"
  # with no hall in the home yet, one that was made in the XDG folder is a candidate too, and moves in
  other=""; [ "$HOME_DIR" = "$XDG_HALL" ] || [ -n "${BILSKIRNIR_DATA_HOME:-}" ] || other="$XDG_HALL"
  for c in "$APP" "${YMIR_RUNTIME_DIR:-$HOME/ymir-runtime}/apps/bilskirnir" $other $roots ${BILSKIRNIR_CANDIDATES:-}; do
    db="$c/data/grokbot.db"
    [ -f "$db" ] && [ ! -L "$c/data" ] || continue
    sz=$(stat -c %s "$db" 2>/dev/null || echo 0)
    if [ "$sz" -gt "$best" ]; then
      best=$sz; donor="$(cd "$c" && pwd)"; busy=0
      # never take a hall from under a running server — and never choose a smaller one instead: WAIT
      [ "$donor" != "$APP" ] && [ -f "$c/data/run/server.pid" ] && kill -0 "$(cat "$c/data/run/server.pid" 2>/dev/null)" 2>/dev/null && busy=1
    fi
  done
  _mt="$APP"; while [ "$_mt" != / ] && [ ! -f "$_mt/bin/desktop/main-tree.sh" ]; do _mt="$(dirname "$_mt")"; done
  _canon="$(bash "$_mt/bin/desktop/main-tree.sh" "$_mt" 2>/dev/null || true)"
  db="${_canon:-/nonexistent}/apps/bilskirnir/data/grokbot.db"
  if [ -f "$db" ] && [ ! -L "${_canon}/apps/bilskirnir/data" ]; then
    sz=$(stat -c %s "$db" 2>/dev/null || echo 0); [ "$sz" -gt "$best" ] && donor="${_canon}/apps/bilskirnir"
  fi
fi
check=0; [ "${1:-}" = "--check" ] && check=1
# A second hall with state of its own is named, never merged behind anybody's back and never removed.
if [ -z "${BILSKIRNIR_DATA_HOME:-}" ] && [ "$HOME_DIR" != "$XDG_HALL" ] && [ -f "$HOME_DIR/data/grokbot.db" ] \
   && [ -f "$XDG_HALL/data/grokbot.db" ] && [ ! -L "$XDG_HALL/data" ] && [ ! -e "$XDG_HALL/data/merged-into" ]; then
  printf 'data-home: another hall holds its own conversations at %s — bring them into this one with:\n  python3 %s/scripts/hall-merge.py %s %s\n' \
    "$XDG_HALL" "$APP" "$XDG_HALL" "$HOME_DIR" >&2
fi
if [ "${busy:-0}" = 1 ]; then
  # the real hall is in use by another checkout's running server: change nothing now (this checkout keeps working
  # as it is), and let the next start after that server stops make the move
  printf 'data-home: waiting — the real hall (%s) is in use by a running server; nothing moved\n' "$donor"
  exit 0
fi

state=0
for name in data .env; do
  here="$APP/$name"; there="$HOME_DIR/$name"
  if [ -L "$here" ] && [ "$(readlink -f "$here")" = "$(readlink -f "$there" 2>/dev/null || printf '%s' "$there")" ]; then
    continue
  fi
  state=1
  if [ "$check" = 1 ]; then
    if [ -e "$there" ]; then printf 'would link %s → %s (the checkout copy set aside)\n' "$name" "$there"
    elif [ -e "$here" ]; then printf 'would move %s into %s\n' "$name" "$HOME_DIR"
    else printf 'would create %s in %s\n' "$name" "$HOME_DIR"; fi
    continue
  fi
  mkdir -p "$HOME_DIR"
  if [ -e "$there" ]; then
    # the home already has it: keep this checkout's copy beside it, never lose it
    [ -e "$here" ] || [ -L "$here" ] && mv "$here" "$here.aside-$STAMP"
  elif [ "$donor" != "$APP" ] && { [ -e "$donor/$name" ] && [ ! -L "$donor/$name" ]; }; then
    # another checkout holds the real hall: it moves into the home, and is linked where it was
    mv "$donor/$name" "$there" && ln -s "$there" "$donor/$name"
    [ -e "$here" ] || [ -L "$here" ] && mv "$here" "$here.aside-$STAMP"
  elif [ -e "$here" ] && [ ! -L "$here" ]; then
    mv "$here" "$there"
  else
    rm -f "$here" 2>/dev/null
    if [ "$name" = data ]; then mkdir -p "$there"; else : > "$there"; chmod 600 "$there"; fi
  fi
  ln -s "$there" "$here"
  printf 'data-home: %s → %s\n' "$name" "$there"
done

if [ "$check" = 1 ]; then
  [ "$state" = 0 ] && { printf 'linked\t%s\n' "$HOME_DIR"; exit 0; }
  exit 1
fi
exit 0
