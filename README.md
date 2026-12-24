# DealRush

A freelance marketplace where the price is negotiated. Clients publish projects, freelancers send
proposals, both sides meet in a live negotiation room, and a final offer accepted by both becomes a contract with
milestones.

| Part | Technology |
|---|---|
| Frontend | Next.js 16, TypeScript, Tailwind CSS |
| Backend | FastAPI, SQLAlchemy, Alembic, Python 3.13 |
| Data | PostgreSQL 17, Redis 7 |
| Identity | Keycloak 26.4 (OpenID Connect, code flow with PKCE) |
| Edge | Nginx, HTTPS |

[Architecture](docs/ARCHITECTURE.md) | [Security](docs/SECURITY.md) | [Build contract and API list](docs/CONTRACT.md) |
API reference at <https://localhost/api/docs> while the stack runs

## Start

You need Docker with Compose v2.24 or newer, about 4 GB of memory for containers, and free ports 80 and 443.

```sh
cp .env.example .env
docker compose up --build
```

Wait until `nginx` starts, which is the last service, then open <https://localhost>. The first start takes a few minutes: images are
built, databases and the Keycloak realm are created, migrations run and demo data is added.

The browser warns about the certificate because Nginx generated it itself. Accept the warning, or trust the certificate:

```sh
docker compose cp nginx:/etc/nginx/certs/fullchain.pem dealrush.crt
```

- Windows PowerShell: `Import-Certificate -FilePath dealrush.crt -CertStoreLocation Cert:\CurrentUser\Root`
- macOS: `security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db dealrush.crt`
- Firefox keeps its own list: open the page and add the exception.

Restart the browser afterwards. The certificate cannot sign other certificates, so trusting it covers this site only.

### Demo accounts

The password of all of them is `DealRush!2026`.

| Email | Role |
|---|---|
| client@dealrush.dev, client2@dealrush.dev | client |
| freelancer@dealrush.dev, freelancer2@dealrush.dev, freelancer3@dealrush.dev | freelancer |
| admin@dealrush.dev | administrator |

They exist only because the development realm contains them. Remove the `users` entries with an `@dealrush.dev` address from
`infra/keycloak/realm-dealrush.json` before any deployment.

### Walk through the main flow

Use two browser profiles, so both parties are signed in at once.

1. Sign in as `client@dealrush.dev` and publish a project.
2. In the other profile, sign in as `freelancer@dealrush.dev`, open the project and send a proposal.
3. As the client, open the proposal and invite the freelancer to negotiate.
4. Chat and exchange offers. Both windows update live.
5. One side sends a **final** offer and the other accepts it. The contract appears with three milestones.

You can also register a new account; you choose client or freelancer after the first sign-in.

## Everyday commands

```sh
docker compose up --build -d          # start or update in the background
docker compose logs -f backend        # follow one service
docker compose down                   # stop, keep the data
docker compose down -v                # stop and DELETE all data, including accounts and the certificate
```

Hot reload for frontend and backend, still at <https://localhost>:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

This also binds PostgreSQL (55432), Redis (56379) and the backend (58000) to 127.0.0.1 for debugging.

The Keycloak admin console is not reachable through Nginx. Administer the realm from inside the container:

```sh
docker compose exec keycloak bash
/opt/keycloak/bin/kcadm.sh config credentials --server http://localhost:8080/auth --realm master --user admin --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"
/opt/keycloak/bin/kcadm.sh get users -r dealrush --fields username,enabled
```

## Tests

The backend tests run against real, throwaway PostgreSQL and Redis containers; only Keycloak is faked.

```sh
docker compose -f docker-compose.test.yml run --rm tests pytest -q
docker compose -f docker-compose.test.yml run --rm tests pytest -q tests/test_rbac.py    # one file
```

After `requirements*.txt` changed, run `docker compose -f docker-compose.test.yml build tests`. To run two suites at once, give the second its own
database: put `TEST_DB_NAME=dealrush_b` in front of the command.

With the stack running, `bash infra/test/smoke.sh` checks the proxy and Keycloak from outside: redirects, TLS versions, headers,
blocked paths, PKCE and unpublished ports.

## Configuration

Everything is in `.env`; `.env.example` explains each value. Compose stops with a clear message when a secret is missing.

- **Secrets are used at first start.** The databases and the realm are created with them. To change one later,
  change it in PostgreSQL or Keycloak too, or start over with `docker compose down -v`.
- **Other ports.** For example `HTTPS_PORT=8443`, `HTTP_PORT=8080` and `PUBLIC_URL=https://localhost:8443`. The realm stores the
  address, so set this before the first start.
- **Google sign-in.** Fill in the three `GOOGLE_*` values before the first start.

### A real domain

1. Set `PUBLIC_URL`, `SERVER_NAME`, `ENVIRONMENT=production`, `HSTS_MAX_AGE=31536000` and `SEED_DEMO_DATA=false`, generate every secret, and remove
   the demo users from the realm file.
2. Get a certificate with certbot on the host, for example `certbot certonly --standalone -d example.com` while Nginx is stopped.
3. Mount a directory holding `fullchain.pem` and `privkey.pem` in place of the `nginx-certs` volume in `docker-compose.yml`:
   `./certs:/etc/nginx/certs:ro`. Both files must be readable by user id 101, which Nginx runs as. A certificate you provide is never replaced.
4. Renew with a deploy hook that copies the two files again and runs `docker compose exec nginx nginx -s reload`.

### Share it through a tunnel

Needs an ngrok account. Set `NGROK_CONFIG` in `.env` to the path of your `ngrok.yml`, then:

```bash
bash infra/tunnel.sh start   # prints the public address
bash infra/tunnel.sh stop    # back to https://localhost
```

The script moves the whole application to the public address, so sign-in on `https://localhost` stops working until you run `stop`.
A free address can change when the tunnel restarts; run `start` again if it does.

The secrets in `.env.example` and the demo passwords are in this repository, so anyone can read them. Replace the secrets before
sharing an installation, and share the address only with people who may use the administrator account.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `port is already allocated` | Something else uses 80 or 443. Stop it or choose other ports as above. |
| "Starting up" page | An application container is not ready. `docker compose ps` shows which one; read its logs. |
| `set ... in .env` error | `.env` is missing or incomplete. Compare it with `.env.example`. |
| "Too many attempts" when signing in | 10 credential submissions per address in 5 minutes. Wait for the time in `Retry-After`. |
| Correct password refused | Five failures lock the account for a minute, longer each time. |
| `password authentication failed` in logs | `.env` changed after the first start. See "Secrets are used at first start". |
| `init.sh` fails with `\r` | The checkout converted line endings. Run `git add --renormalize .` and check the files out again. |

## Known limits

- No payments. Contract amounts are recorded, money is not moved.
- No email. Addresses are not verified and there is no password reset, because no mail server is part of the stack.
- One Keycloak and one backend container. The backend keeps no session or room state in memory and can be scaled; Keycloak runs with a local cache.
- With Docker Desktop all local browsers share one address, so per-address limits apply to them together.
- The Keycloak realm is imported once. Later edits to the realm file do not reach an existing database.

## Layout

```
backend/     FastAPI application: routes, controllers, services, repositories; Alembic migrations; tests
frontend/    Next.js application
infra/       nginx, keycloak (realm, login theme), postgres init, test helpers
docs/        architecture, security, build contract
```
