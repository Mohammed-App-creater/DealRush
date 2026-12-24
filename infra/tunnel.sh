#!/usr/bin/env bash
# Share the running stack through ngrok, or go back to localhost.
#   bash infra/tunnel.sh start | stop
# The public address is part of the token issuer, the redirect URIs and the CORS allowlist,
# so all of them have to change together.
set -euo pipefail
cd "$(dirname "$0")/.."

set_env() { # name value
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi
}

apply() { # public-url tunnel-host
  set_env PUBLIC_URL "$1"
  set_env TUNNEL_HOST "$2"
  # Exactly one redirect URI is registered at any time.
  MSYS_NO_PATHCONV=1 docker compose exec -T -e NEW_URL="$1" keycloak bash -euc '
    k="/opt/keycloak/bin/kcadm.sh"; c="--config /tmp/kcadm.config"
    trap "rm -f /tmp/kcadm.config" EXIT
    $k config credentials $c --server http://localhost:8080/auth --realm master \
      --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" 2>/dev/null
    id=$($k get clients $c -r dealrush -q clientId=dealrush-web --fields id --format csv --noquotes | tr -d "\r")
    $k update "clients/$id" $c -r dealrush -s "rootUrl=$NEW_URL" \
      -s "redirectUris=[\"$NEW_URL/api/v1/auth/callback\"]" \
      -s "attributes.\"post.logout.redirect.uris\"=$NEW_URL/"'
  docker compose up -d --build --wait keycloak backend frontend nginx
}

case "${1:-}" in
  start)
    grep -q '^NGROK_CONFIG=.' .env || { echo "Set NGROK_CONFIG in .env to the path of your ngrok.yml first." >&2; exit 1; }
    set_env COMPOSE_PATH_SEPARATOR :
    set_env COMPOSE_FILE docker-compose.yml:docker-compose.tunnel.yml
    docker compose up -d --no-deps tunnel
    url=
    for _ in $(seq 20); do
      url=$(docker compose logs tunnel | grep -oE 'url=https://[^ ]+' | tail -1 | cut -d= -f2 || true)
      [ -n "$url" ] && break
      sleep 1
    done
    [ -n "$url" ] || { echo "The tunnel did not start: docker compose logs tunnel" >&2; exit 1; }
    apply "$url" "${url#https://}"
    echo "Shared at $url"
    ;;
  stop)
    docker compose rm -sf tunnel
    apply https://localhost ""
    set_env COMPOSE_FILE docker-compose.yml
    echo "Back to https://localhost"
    ;;
  *) echo "usage: bash infra/tunnel.sh start|stop" >&2; exit 2 ;;
esac
