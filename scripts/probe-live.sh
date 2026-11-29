#!/bin/sh
# Post-deploy checks against the live site (SPEC-platform §10; security_Rules.md HDR-1, HDR-2, SEC-3, SEC-4).
# Usage: sh scripts/probe-live.sh <domain>     e.g. sh scripts/probe-live.sh example.com
# Exits non-zero if any check fails.

DOMAIN="${1:?usage: probe-live.sh <domain>}"
BASE="https://$DOMAIN"
failures=0

pass() { printf '  ok    %s\n' "$1"; }
fail() { printf '  FAIL  %s\n' "$1"; failures=$((failures + 1)); }

echo "== HTTPS (HDR-1)"
redirect=$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 20 "http://$DOMAIN/")
case "$redirect" in
  "301 https://$DOMAIN/"*) pass "http:// redirects to https:// (301)" ;;
  *) fail "http:// redirect: got '$redirect'" ;;
esac

echo "== Health"
health=$(curl -sS --max-time 20 "$BASE/api/health")
[ "$health" = '{"status":"ok"}' ] && pass "/api/health answers ok" || fail "/api/health returned '$health'"

echo "== Security headers on the app page (HDR-2)"
headers=$(curl -sS -D - -o /dev/null -H 'Accept: text/html' --max-time 20 "$BASE/" | tr -d '\r')
check_header() {
  # Header names are case-insensitive. Hostinger's CDN adds a second CSP header
  # (upgrade-insecure-requests only), so CSP is matched against any of its lines.
  if printf '%s\n' "$headers" | grep -qiF "$1: $2"; then pass "$1"; else fail "$1 should be: $2"; fi
}
check_header content-security-policy "default-src 'self';script-src 'self';style-src 'self';img-src 'self' data:;font-src 'self';connect-src 'self';object-src 'none';base-uri 'self';form-action 'self';frame-ancestors 'none';upgrade-insecure-requests"
check_header strict-transport-security 'max-age=31536000; includeSubDomains'
check_header x-content-type-options nosniff
check_header x-frame-options DENY
check_header referrer-policy strict-origin-when-cross-origin
check_header permissions-policy 'camera=(), microphone=(), geolocation=(), payment=()'
check_header cross-origin-opener-policy same-origin
check_header cross-origin-resource-policy same-origin
if printf '%s\n' "$headers" | grep -qi '^x-powered-by:'; then fail "x-powered-by is sent"; else pass "no x-powered-by"; fi
if printf '%s\n' "$headers" | grep -qi '^access-control-allow-origin:'; then fail "CORS header is sent (HDR-3)"; else pass "no CORS headers (HDR-3)"; fi

echo "== Files that must not be reachable (SEC-3, SEC-4)"
for path in \
  /.env /.env.local /.git/HEAD /.git/config /.htaccess \
  /package.json /pnpm-lock.yaml /pnpm-workspace.yaml /tsconfig.json \
  /src/server/index.ts /src/server/app.ts /dist/server/index.js /dist/client/index.html \
  /node_modules/fastify/package.json /CLAUDE.md /security_Rules.md \
  /default.php /backup.zip /dump.sql /app.log /console.log /stderr.log \
  /assets/index.js.map; do
  code=$(curl -sS -o /dev/null -w '%{http_code}' -H 'Accept: text/html' --max-time 15 "$BASE$path")
  case "$code" in
    403|404) pass "$path → $code" ;;
    *) fail "$path → $code (expected 403 or 404)" ;;
  esac
done

echo
if [ "$failures" -eq 0 ]; then
  echo "All checks passed for $DOMAIN"
else
  echo "$failures check(s) FAILED for $DOMAIN"
  exit 1
fi
