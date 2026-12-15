#!/usr/bin/env bash
# android-app.sh — the phone shell's repository carries no hall address (RULES/04), and reads a typed one safely.
set -eu
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
# A build may be GIVEN a hall from outside the tree (~/.config/bilskirnir/android.properties or -PhallUrl=), so the
# app never asks. The tree itself names none: no web address in the build or the code, and both settings default empty.
if grep -rnE 'https?://[A-Za-z0-9]' "$ROOT/android/app/build.gradle.kts" "$ROOT/android/app/src/main/java" \
    "$ROOT/android/gradle.properties" "$ROOT/android/build.gradle.kts"; then
  echo "FAIL the tree names a web address"; exit 1
fi
for name in hallUrl hallLoginUrl; do
  grep -q "setting(\"$name\", \"\")" "$ROOT/android/app/build.gradle.kts" || { echo "FAIL $name does not default to empty"; exit 1; }
  if grep -nE "^[[:space:]]*$name[[:space:]]*=" "$ROOT/android/gradle.properties"; then
    echo "FAIL the tree sets $name"; exit 1
  fi
done
echo "ok   the tree names no hall address"
javac -d "$T" "$ROOT/android/app/src/main/java/org/zerwiz/bilskirnir/HallAddress.java" "$ROOT/tests/android/HallAddressTest.java"
java -cp "$T" org.zerwiz.bilskirnir.HallAddressTest
