#!/bin/bash
# Checks the running stack from the outside: bash infra/test/smoke.sh
# Needs curl. Self-signed certificate, hence -k. Covers the reverse proxy and Keycloak only.
set -u
base=${PUBLIC_URL:-https://localhost}
http=${HTTP_URL:-http://localhost}
realm=$base/auth/realms/dealrush
fail=0
check() { # description, expected (regex), actual
  if [[ $3 =~ $2 ]]; then echo "ok    $1"; else echo "FAIL  $1: expected /$2/, got: ${3:0:200}"; fail=1; fi
}
code() { curl -sk -o /dev/null -w '%{http_code}' --path-as-is "$@"; }
location() { curl -sk -o /dev/null -w '%{redirect_url}' "$@"; }

check "http redirects to https" "^301 $base/projects\?q=a$" "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "$http/projects?q=a")"
check "forged host goes to the canonical address" "^$base/" "$(location -H 'Host: evil.example' "$base/")"
check "TLS 1.1 refused" "^000$" "$(code --tls-max 1.1 "$base/")"
check "TLS 1.2 accepted" "^200$" "$(code --tls-max 1.2 "$realm/.well-known/openid-configuration")"
check "issuer" "\"issuer\":\"$realm\"" "$(curl -sk "$realm/.well-known/openid-configuration")"
for p in /auth/admin/ /auth/admin/master/console/ /auth/realms/master/ /auth/realms/master/.well-known/openid-configuration \
  /auth/realms/dealrush/../master/.well-known/openid-configuration /auth/realms/dealrush/%2e%2e/master/ \
  '/auth/realms/dealrush;x/.well-known/openid-configuration' '/auth/admin;x/' //auth//admin/ /auth/metrics /auth/health \
  /auth/realms/dealrush/clients-registrations/openid-connect \
  /api/internal/login-throttle /api//internal/login-throttle /api/%69nternal/login-throttle /api/v1/../internal/login-throttle; do
  check "blocked $p" "^404$" "$(code "$base$p")"
done
check "body over 1 MB refused" "^413$" "$(head -c 1100000 /dev/zero | code -X POST --data-binary @- "$realm/protocol/openid-connect/token")"

auth="$realm/protocol/openid-connect/auth?client_id=dealrush-web&response_type=code&scope=openid&state=s&nonce=n"
cb="&redirect_uri=$base/api/v1/auth/callback"
pkce="&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256"
check "code flow without PKCE refused" "error=invalid_request.*code_challenge" "$(location "$auth$cb")"
check "PKCE method plain refused" "error=invalid_request" "$(location "$auth$cb&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=plain")"
check "code flow with PKCE shows the login page" "^200$" "$(code "$auth$cb$pkce")"
check "foreign redirect_uri refused" "^400$" "$(code "$auth$pkce&redirect_uri=https://evil.example/cb")"
check "implicit flow refused" "unauthorized_client|unsupported_response_type" "$(location "${auth/response_type=code/response_type=token}$cb$pkce")"
check "password grant without the client secret refused" "unauthorized_client|invalid_client" "$(curl -sk -d 'grant_type=password&client_id=dealrush-web&username=client@dealrush.dev&password=x' "$realm/protocol/openid-connect/token")"

for port in 5432 6379 8080 9000 8000 3000; do
  check "port $port not published by this stack" "^$" "$(docker ps --filter label=com.docker.compose.project=dealrush --format '{{.Ports}}' | grep -oE "(0\.0\.0\.0|\[::\]|127\.0\.0\.1):[0-9]+->$port/" | grep -v ':80->8080/' )"
done
headers=$(curl -skI "$base/unknown-$RANDOM")
for h in strict-transport-security 'x-frame-options: DENY' 'x-content-type-options: nosniff' referrer-policy permissions-policy; do
  check "header $h" "yes" "$(grep -qi "^$h" <<<"$headers" && echo yes)"
done
exit $fail
