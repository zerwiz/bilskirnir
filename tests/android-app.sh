#!/usr/bin/env bash
# android-app.sh — the phone shell carries no hall address (RULES/04), and reads a typed one safely.
set -eu
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
if grep -rnE 'BILSKIRNIR_URL|HALL_LOGIN_URL|bilskirnirUrl|hallLoginUrl' "$ROOT/android/app"; then
  echo "FAIL the build puts a hall address into the APK"; exit 1
fi
echo "ok   no hall address is built into the app"
javac -d "$T" "$ROOT/android/app/src/main/java/org/zerwiz/bilskirnir/HallAddress.java" "$ROOT/tests/android/HallAddressTest.java"
java -cp "$T" org.zerwiz.bilskirnir.HallAddressTest
