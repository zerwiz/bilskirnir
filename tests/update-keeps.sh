#!/usr/bin/env bash
# update-keeps.sh — an update keeps the chats and the memory, however the hall is opened (2026-11-28).
#
# Two releases of an installed hall, a Ymir home, and the two ways a start happens: from a terminal (YMIR_HOME set)
# and from the launcher (no YMIR_HOME). Everything is fenced inside a temp folder: HOME, the pin and the releases.
set -u
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
pass=0; fail=0
ok()  { pass=$((pass+1)); printf 'ok   %s\n' "$1"; }
bad() { fail=$((fail+1)); printf 'FAIL %s\n' "$1"; }
unset BILSKIRNIR_DATA_HOME YMIR_HOME XDG_DATA_HOME XDG_CONFIG_HOME
export HOME="$T/user" YMIR_RUNTIME_DIR="$T/no-pin"
YH="$HOME/Documents/ymirhome"; mkdir -p "$YH"
release() { local d="$T/apps/bilskirnir/releases/$1"; mkdir -p "$d/scripts"; cp "$SRC"/scripts/{data-home.sh,ymir-root.sh,hall-merge.py} "$d/scripts/"; printf '%s' "$d"; }
make_db() {  # <file> <bot-id> <text>
  python3 -I - "$@" <<'PY'
import sqlite3, sys
f, bot, text = sys.argv[1:4]
d = sqlite3.connect(f)
d.executescript("""
CREATE TABLE users(id TEXT PRIMARY KEY, created_at INTEGER);
CREATE TABLE bots(id TEXT PRIMARY KEY, user_id TEXT, name TEXT, is_primary INTEGER, engine TEXT, engine_port INTEGER, generation INTEGER);
CREATE TABLE rows(bot_id TEXT, generation INTEGER, seq INTEGER, body TEXT, PRIMARY KEY(bot_id, generation, seq));
CREATE TABLE memories(id TEXT PRIMARY KEY, bot_id TEXT, text TEXT);
""")
d.execute("INSERT INTO users VALUES (?,1)", ('u-' + bot,))
d.execute("INSERT INTO bots VALUES (?,?,?,1,'primary',NULL,1)", (bot, 'u-' + bot, 'Nanna'))
d.execute("INSERT INTO rows VALUES (?,1,1,?)", (bot, text))
d.execute("INSERT INTO memories VALUES (?,?,?)", ('m-' + bot, bot, text + ' memory'))
d.commit()
PY
}
q() { python3 -I -c 'import sqlite3,sys; print(sqlite3.connect(sys.argv[1]).execute(sys.argv[2]).fetchone()[0])' "$1" "$2"; }

# release one, opened from a terminal: the hall is made in the home, with a chat and a memory
A="$(release aaa)"; YMIR_HOME="$YH" bash "$A/scripts/data-home.sh" >/dev/null
make_db "$A/data/grokbot.db" first 'the old chat'
mkdir -p "$A/data/engines/nanna/memories"; printf 'remember me\n' > "$A/data/engines/nanna/memories/MEMORY.md"
printf 'SESSION_SECRET=x\n' > "$A/.env"

# an update, opened from the launcher: no YMIR_HOME
B="$(release bbb)"; bash "$B/scripts/data-home.sh" >/dev/null
[ "$(readlink -f "$B/data")" = "$YH/bilskirnir/data" ] && ok "the new release opens the same hall from the launcher" || bad "new release opened $(readlink -f "$B/data")"
[ "$(q "$B/data/grokbot.db" 'select body from rows')" = 'the old chat' ] && ok "the chat is there" || bad "chat lost"
grep -q 'remember me' "$B/data/engines/nanna/memories/MEMORY.md" && ok "the memory is there" || bad "memory lost"
grep -q SESSION_SECRET "$B/.env" && ok "the settings are there" || bad ".env lost"
[ ! -e "$HOME/.local/share/ymir/bilskirnir" ] && ok "no second hall was made" || bad "a second hall appeared"
bash "$A/scripts/data-home.sh" >/dev/null; [ "$(readlink -f "$A/data")" = "$YH/bilskirnir/data" ] && ok "a rollback keeps it too" || bad "rollback moved"

# a release already relinked to the wrong hall (what happened) comes back, and the stray hall is named
X="$HOME/.local/share/ymir/bilskirnir"; mkdir -p "$X/data/engines/nanna/memories"; make_db "$X/data/grokbot.db" stray 'the stray chat'
printf 'stray memory\n' > "$X/data/engines/nanna/memories/MEMORY.md"
ln -sfn "$X/data" "$B/data"
out="$(bash "$B/scripts/data-home.sh" 2>&1)"
[ "$(readlink -f "$B/data")" = "$YH/bilskirnir/data" ] && ok "a release on the wrong hall is linked back" || bad "still wrong: $out"
printf '%s' "$out" | grep -q 'hall-merge.py' && ok "the second hall is named with the command that merges it" || bad "not named: $out"
[ -f "$X/data/grokbot.db" ] && ok "the stray hall is left whole" || bad "stray removed"

# the merge
M="$B/scripts/hall-merge.py"; DB="$YH/bilskirnir/data/grokbot.db"
python3 -I "$M" "$X" "$YH/bilskirnir" >/dev/null && [ "$(q "$DB" 'select count(*) from rows')" = 1 ] && ok "a dry run changes nothing" || bad "dry run wrote"
sleep 60 & live=$!; mkdir -p "$YH/bilskirnir/data/run"; echo "$live" > "$YH/bilskirnir/data/run/server.pid"
python3 -I "$M" "$X" "$YH/bilskirnir" --apply >/dev/null 2>&1; rc=$?; kill "$live"; : > "$YH/bilskirnir/data/run/server.pid"
[ "$rc" != 0 ] && ok "refused while the hall runs" || bad "merged under a running hall"
python3 -I "$M" "$X" "$YH/bilskirnir" --apply >/dev/null && ok "merge runs" || bad "merge failed"
[ "$(q "$DB" "select count(*) from rows where bot_id='first'")" = 2 ] && ok "both chats are on the first agent" || bad "rows"
[ "$(q "$DB" "select generation from rows where body='the stray chat'")" = -1 ] && ok "the stray chat is a past conversation" || bad "generation"
[ "$(q "$DB" 'select generation from bots')" = 1 ] && ok "the current conversation is untouched" || bad "current moved"
[ "$(q "$DB" 'select count(*) from memories')" = 2 ] && ok "its memories came along" || bad "memories"
grep -q 'remember me' "$YH/bilskirnir/data/engines/nanna/memories/MEMORY.md" && grep -q 'stray memory' "$YH/bilskirnir/data/engines/nanna/memories/MEMORY.from-other-hall.md" && ok "memory files sit beside each other" || bad "memory files"
python3 -I "$M" "$X" "$YH/bilskirnir" --apply >/dev/null; [ "$(q "$DB" 'select count(*) from rows')" = 2 ] && ok "running it again copies nothing twice" || bad "doubled"
ls "$YH/bilskirnir/data/backups/"*.db >/dev/null 2>&1 && ok "the hall was backed up first" || bad "no backup"

# only the XDG hall exists (the first start was from the launcher on an older release): it moves into the home
export HOME="$T/user2"; YH2="$HOME/Documents/ymirhome"; mkdir -p "$YH2"; X2="$HOME/.local/share/ymir/bilskirnir"
mkdir -p "$X2/data"; make_db "$X2/data/grokbot.db" only 'the only chat'
C="$(release ccc)"; bash "$C/scripts/data-home.sh" >/dev/null
[ "$(q "$YH2/bilskirnir/data/grokbot.db" 'select body from rows')" = 'the only chat' ] && ok "a lone XDG hall moves into the home" || bad "lone hall not adopted"

# a machine with no Ymir home keeps the XDG folder across updates
export HOME="$T/user3"; mkdir -p "$HOME"
D="$(release ddd)"; bash "$D/scripts/data-home.sh" >/dev/null; E="$(release eee)"; bash "$E/scripts/data-home.sh" >/dev/null
[ "$(readlink -f "$E/data")" = "$HOME/.local/share/ymir/bilskirnir/data" ] && ok "with no Ymir home, one XDG hall" || bad "xdg"

printf '%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
