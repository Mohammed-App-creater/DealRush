#!/bin/bash
# Runs once, when the data volume is empty. Each service gets its own database and its own
# unprivileged owner; neither can connect to the other's database.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v dealrush_pw="$DEALRUSH_DB_PASSWORD" -v keycloak_pw="$KEYCLOAK_DB_PASSWORD" <<'SQL'
CREATE ROLE dealrush LOGIN PASSWORD :'dealrush_pw';
CREATE ROLE keycloak LOGIN PASSWORD :'keycloak_pw';
CREATE DATABASE dealrush OWNER dealrush;
CREATE DATABASE keycloak OWNER keycloak;
REVOKE ALL ON DATABASE dealrush, keycloak, postgres FROM PUBLIC;
SQL
