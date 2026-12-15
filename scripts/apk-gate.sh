#!/usr/bin/env bash
# apk-gate.sh — the APK test environment for Bilskirnir (runbook android-apks.md, "The test environment is the gate").
#
#   scripts/apk-gate.sh [--keep] [out-dir]
#
# On this machine, with nothing on the operator's screen:
#   1. a hall is raised on fenced ground (its own database, home and runtime; no real data) on a loopback port;
#   2. the debug APK is built with that address (a debug build only; the release build never allows cleartext);
#   3. an Android 14 x86_64 emulator starts headless (no window, no audio) from a fixed image;
#   4. the APK is installed; `adb reverse` lets the phone reach the hall; the app opens it;
#   5. tests/android/gate.mjs drives the app's own WebView over its DevTools socket: the page finishes loading inside 15 s,
#      the Docs panel opens, an agent writes a document while the phone shows it, "undo that" is heard, a hostile
#      artifact reaches nothing, every request returns;
#   6. logcat is read for FATAL EXCEPTION, ANR and a WebView renderer crash;
#   7. a short report (version, image, road, each step, pass or fail) is written beside the APK.
# It exits 0 only when every step passes. What this gate does NOT prove is named in the report's "Not proven" section.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KEEP=0; [ "${1:-}" = "--keep" ] && { KEEP=1; shift; }
OUT="${1:-$ROOT/android/app/build/gate}"
mkdir -p "$OUT"
SDK="${ANDROID_HOME:-$HOME/Android/Sdk}"; export ANDROID_HOME="$SDK" ANDROID_SDK_ROOT="$SDK"
[ -z "${JAVA_HOME:-}" ] && command -v mise >/dev/null && export JAVA_HOME="$(mise where java@temurin-21.0.13.1+2.0.LTS 2>/dev/null || true)"
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"; mkdir -p "$ANDROID_AVD_HOME"
ADB="$SDK/platform-tools/adb"; EMU="$SDK/emulator/emulator"; AVDM="$SDK/cmdline-tools/latest/bin/avdmanager"
AVD="${GATE_AVD:-bilskirnir-gate}"; SERIAL="emulator-${GATE_EMU_PORT:-5584}"; EMU_PORT="${GATE_EMU_PORT:-5584}"
PORT="${GATE_HALL_PORT:-$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')}"
TMPD="$(mktemp -d "${TMPDIR:-/tmp}/apk-gate-XXXXXX")"
REPORT="$OUT/gate-report.md"; STEPS=()
LOG="$OUT/gate.log"; : > "$LOG"
say() { printf '%s\n' "$*" | tee -a "$LOG"; }
step() { STEPS+=("$1|$2|$3"); say "$2  $1 — $3"; }
pids=()
cleanup() {
  set +e
  "$ADB" -s "$SERIAL" reverse --remove-all >/dev/null 2>&1
  "$ADB" -s "$SERIAL" forward --remove-all >/dev/null 2>&1
  [ "$KEEP" = 1 ] || { "$ADB" -s "$SERIAL" emu kill >/dev/null 2>&1; }
  for p in "${pids[@]:-}"; do [ -n "$p" ] && kill "$p" >/dev/null 2>&1; done
  sleep 1
  [ "$KEEP" = 1 ] || pkill -f "qemu-system.*$AVD" >/dev/null 2>&1
  rm -rf "$TMPD"
}
trap cleanup EXIT
fail() { step "$1" FAIL "$2"; write_report fail; exit 1; }

write_report() {
  local verdict="$1" ver
  ver="$(grep -E 'versionName' "$ROOT/android/app/build.gradle.kts" | head -1 | sed -E 's/.*"([^"]+)".*/\1/')"
  {
    echo "# Bilskirnir APK gate — $( [ "$verdict" = pass ] && echo PASS || echo FAIL )"
    echo
    echo "- app version: $ver (debug build, the gate's own hall address)"
    echo "- image: Android 14 (API 34) x86_64, headless, no audio, fresh data, KVM"
    echo "- road: the phone reaches the hall through \`adb reverse\` to this machine's loopback; no home-network address is used"
    echo "- run: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo
    echo "| Step | Result | Detail |"; echo "|---|---|---|"
    for s in "${STEPS[@]}"; do IFS='|' read -r a b c <<<"$s"; echo "| $a | $b | $c |"; done
    echo
    echo "## Not proven by this gate"
    echo
    echo "- **Off the home network.** The hall here is on this machine's loopback; the phone's traffic is not sent out through the public address. The runbook's leg 2 needs the public road and is run by the arm that owns it."
    echo "- **The house voice.** There is no voice engine, speech model or realtime key on fenced ground, so 'Tap to start' → greeting in the house voice, and one spoken question, are not run here. The Docs voice commands are proven by their words (\`tests/doc-voice.mts\`) and by the page's own hook in this gate; a real spoken line needs the voice engine."
    echo "- **A real phone.** An adb device or the operator's word is still the last check."
  } > "$REPORT"
  say "report: $REPORT"
}

command -v node >/dev/null || fail "tools" "node is missing"
[ -e /dev/kvm ] || fail "tools" "/dev/kvm is missing: the emulator would be too slow to mean anything"
[ -x "$EMU" ] || fail "tools" "the emulator is not installed under $SDK"

# 1. the hall, on fenced ground
mkdir -p "$TMPD/engines" "$TMPD/ymirhome" "$TMPD/runtime" "$TMPD/hermes"
( cd "$ROOT/server" && exec env -i PATH="$PATH" HOME="$TMPD" PORT="$PORT" HOST=127.0.0.1 SESSION_SECRET=gate-secret LOCAL_OPERATOR=operator@example.test \
    DB_PATH="$TMPD/hall.db" ENGINES_DIR="$TMPD/engines" ENGINE_PORT_BASE=39100 HERMES_BIN=/bin/false HERMES_URL=http://127.0.0.1:9 HERMES_HOME_PRIMARY="$TMPD/hermes" \
    YMIR_HOME="$TMPD/ymirhome" YMIR_RUNTIME_DIR="$TMPD/runtime" BILSKIRNIR_DESK=orgo GROKBOT_NO_SCHEDULER=1 BILSKIRNIR_BELL=0 \
    node --import tsx src/index.ts > "$TMPD/hall.log" 2>&1 ) &
pids+=($!)
for _ in $(seq 1 100); do curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break; sleep 0.3; done
curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 || { cat "$TMPD/hall.log" >> "$LOG"; fail "hall" "the fenced hall did not come up"; }
step "hall" PASS "fenced hall up on loopback"

# 2. the APK
if [ -z "${GATE_APK:-}" ]; then
  ( cd "$ROOT/android" && flock ~/.cache/gradle-one.lock ./gradlew --no-daemon -q :app:assembleDebug "-PhallUrl=http://127.0.0.1:$PORT" "-PhallLoginUrl=" >> "$LOG" 2>&1 ) \
    || fail "build" "the debug build failed (see gate.log)"
  APK="$ROOT/android/app/build/outputs/apk/debug/app-debug.apk"
else APK="$GATE_APK"; fi
[ -f "$APK" ] || fail "build" "no APK at $APK"
step "build" PASS "$(basename "$APK") $(stat -c %s "$APK") bytes"

# 3. the emulator
if ! "$EMU" -list-avds | grep -qx "$AVD"; then
  PKG="$("$SDK/cmdline-tools/latest/bin/sdkmanager" --list_installed 2>/dev/null | awk -F'|' '/system-images;android-34/ {gsub(/ /,"",$1); print $1; exit}')"
  [ -n "$PKG" ] || fail "emulator" "no android-34 system image installed"
  echo no | "$AVDM" create avd -n "$AVD" -k "$PKG" -d pixel_5 --force >> "$LOG" 2>&1 || fail "emulator" "could not create the AVD from $PKG"
fi
"$ADB" start-server >> "$LOG" 2>&1
( "$EMU" -avd "$AVD" -port "$EMU_PORT" -no-window -no-audio -no-boot-anim -no-snapshot -wipe-data -gpu "${GATE_GPU:-swangle_indirect}" -no-metrics -accel on > "$OUT/emulator.log" 2>&1 ) &
pids+=($!)
T0=$SECONDS
"$ADB" -s "$SERIAL" wait-for-device
for _ in $(seq 1 240); do [ "$("$ADB" -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
[ "$("$ADB" -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] || fail "emulator" "it did not finish booting in 8 minutes"
step "emulator" PASS "Android $("$ADB" -s "$SERIAL" shell getprop ro.build.version.release | tr -d '\r') booted headless in $((SECONDS-T0)) s"
"$ADB" -s "$SERIAL" shell settings put global window_animation_scale 0 >/dev/null; "$ADB" -s "$SERIAL" shell settings put global transition_animation_scale 0 >/dev/null

# 4. install, reach the hall, open the app
"$ADB" -s "$SERIAL" reverse "tcp:$PORT" "tcp:$PORT" >> "$LOG" 2>&1
"$ADB" -s "$SERIAL" install -r -g "$APK" >> "$LOG" 2>&1 || fail "install" "adb install failed"
"$ADB" -s "$SERIAL" logcat -c
"$ADB" -s "$SERIAL" shell am start -W -n org.zerwiz.bilskirnir/.MainActivity >> "$LOG" 2>&1 || fail "install" "the app would not start"
step "install" PASS "installed with permissions, started"

# 5. the page, in the app's own WebView
PID=""
for _ in $(seq 1 40); do
  PID="$("$ADB" -s "$SERIAL" shell pidof org.zerwiz.bilskirnir 2>/dev/null | tr -d '\r' | awk '{print $1}')"
  [ -n "$PID" ] && "$ADB" -s "$SERIAL" shell "cat /proc/net/unix" 2>/dev/null | grep -q "webview_devtools_remote_$PID" && break; sleep 0.5
done
"$ADB" -s "$SERIAL" shell "cat /proc/net/unix" 2>/dev/null | grep -q "webview_devtools_remote_$PID" || fail "webview" "the app's WebView exposed no DevTools socket"
"$ADB" -s "$SERIAL" forward tcp:9444 "localabstract:webview_devtools_remote_$PID" >> "$LOG" 2>&1
set +e
( cd "$ROOT/server" && HALL="http://127.0.0.1:$PORT" CDP="http://127.0.0.1:9444" SECRET=gate-secret OUT="$OUT" node --import tsx "$ROOT/tests/android/gate.mjs" ) 2>&1 | tee -a "$LOG" > "$TMPD/gate.out"
GATE=${PIPESTATUS[0]}
set -e
while IFS= read -r l; do case "$l" in "gate:"*) l="${l#gate:}"; IFS='|' read -r a b c <<<"$l"; step "$a" "$b" "$c";; esac; done < "$TMPD/gate.out"
[ "$GATE" = 0 ] || fail "page" "the page checks failed (see gate.log)"

# 6. logcat
"$ADB" -s "$SERIAL" logcat -d > "$OUT/logcat.txt" 2>&1
if grep -E "FATAL EXCEPTION|ANR in org.zerwiz|Process org.zerwiz.bilskirnir .* has died|Render process .* gone|WebView.*crash" "$OUT/logcat.txt" > "$OUT/logcat-bad.txt"; then
  fail "logcat" "$(head -c 200 "$OUT/logcat-bad.txt" | tr '\n' ' ')"
fi
step "logcat" PASS "no FATAL EXCEPTION, no ANR, no renderer crash ($(wc -l < "$OUT/logcat.txt") lines)"
write_report pass
