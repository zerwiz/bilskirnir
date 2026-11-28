#!/usr/bin/env bash
# phone-link.sh — one link that signs one other device in to the hall, once, within 15 minutes.
#
#   scripts/phone-link.sh
#
# Run it on the hall's own machine. It reads this release's .env: the port, the session secret (which never leaves the
# machine), LOCAL_OPERATOR, and BILSKIRNIR_PUBLIC_URL — the address the other device reaches the hall by, such as a
# private-network HTTPS name in front of the loopback port. The hall itself stays on loopback.
# Open the link on that device yourself: a chat app that previews links would use it up.
# Settings: ENV_FILE (this release's .env).
set -euo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$APP/.env}"
[ -r "$ENV_FILE" ] || { printf 'error: no settings at %s\n' "$ENV_FILE" >&2; exit 1; }
val() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true; }
port="$(val PORT)"; port="${port:-8787}"
secret="$(val SESSION_SECRET)"; who="$(val LOCAL_OPERATOR)"
[ -n "$secret" ] && [ -n "$who" ] || { printf 'error: SESSION_SECRET and LOCAL_OPERATOR must be set in %s\n' "$ENV_FILE" >&2; exit 1; }
[ -n "$(val BILSKIRNIR_PUBLIC_URL)" ] || {
  printf 'error: BILSKIRNIR_PUBLIC_URL is not set in %s\nhelp: set it to the HTTPS address your other device reaches this machine by, then start the hall again\n' "$ENV_FILE" >&2; exit 1; }
key="$(printf 'owner-login' | openssl dgst -sha256 -hmac "$secret" -r | cut -d' ' -f1)"
# the key goes to curl on stdin, never on its command line
answer="$(printf 'header = "authorization: Bearer %s"\n' "$key" | curl -fsS -K - -X POST "http://127.0.0.1:$port/api/auth/owner" \
  -H 'content-type: application/json' -d "{\"email\":\"$who\",\"link\":true}")" || { printf 'error: the hall did not answer on port %s\n' "$port" >&2; exit 1; }
printf '%s\n' "$answer" | sed -E 's/.*"url":"([^"]+)".*/\1/'
