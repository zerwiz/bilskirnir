#!/usr/bin/env bash
# android-app.sh — the phone shell carries no hall address (RULES/04), and reads a typed one safely.
set -eu
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
if grep -rnE 'BILSKIRNIR_URL|HALL_LOGIN_URL|bilskirnirUrl|hallLoginUrl' "$ROOT/android/app" \
    "$ROOT/android/gradle.properties" "$ROOT/android/build.gradle.kts"; then
  echo "FAIL the build names a build-time hall address"; exit 1
fi
echo "ok   no build file names a hall address"
javac -d "$T" "$ROOT/android/app/src/main/java/org/zerwiz/bilskirnir/HallAddress.java" "$ROOT/tests/android/HallAddressTest.java"
java -cp "$T" org.zerwiz.bilskirnir.HallAddressTest
