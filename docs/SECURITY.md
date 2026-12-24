# Security

What protects DealRush, where it lives in the code, and how to see it work. Commands assume the stack runs with the values from `.env.example`.
Test names refer to `backend/tests/`; run one with
`docker compose -f docker-compose.test.yml run --rm tests pytest -q -k <name>`.

The outside view in one go: `bash infra/test/smoke.sh`.

## 1. Authentication and authorization

| Control | Where | See it |
|---|---|---|
| OpenID Connect code flow with PKCE S256 | `core/oidc.py`, client `dealrush-web` in `infra/keycloak/realm-dealrush.json` | `smoke.sh`: a request without PKCE, or with method `plain`, is refused |
| State single use and tied to the browser, nonce checked | `services/auth.py` | `test_state_is_single_use`, `test_state_from_another_browser`, `test_nonce_mismatch` |
| Tokens never reach the browser | `core/sessions.py`: opaque cookie `__Host-dr_session`, tokens Fernet-encrypted in Redis under a hash of the cookie | Developer tools show only the opaque cookie. `test_tokens_are_encrypted_and_never_reach_the_browser` |
| JWT validation: RS256 only, signature through JWKS, issuer, audience, expiry, type, revocation | `core/oidc.py`, one validator for cookies and Bearer tokens | `test_auth_tokens.py`, for example `test_alg_none`, `test_hs256_signed_with_the_public_key`, `test_bad_claims` |
| Access tokens live 5 minutes | realm `accessTokenLifespan` | |
| Refresh token rotation, reuse ends the session | realm `revokeRefreshToken`, `refreshTokenMaxReuse: 0`; refresh under a Redis lock in `core/sessions.py` | `test_refresh_rotates_both_tokens`, `test_parallel_requests_spend_the_refresh_token_once`, `test_rejected_refresh_ends_the_session` |
| Revocation and logout | `core/sessions.py`, `core/oidc.py`: session deleted, token and session ids put on a list, Keycloak session ended | `test_logout`, `test_revoked_token`, `test_logout_silences_an_open_socket` |
| Session list, remote sign-out | `GET` and `DELETE /api/v1/auth/sessions` | `test_list_and_revoke_sessions`, `test_cannot_revoke_another_users_session` |
| Role-based access | typed dependencies in `deps.py`. The role in the token must equal the role in the database | `test_rbac.py`, `test_role_in_token_must_match_database` |
| Ownership: someone else's resource answers 404 | services, for example `require_party` in `services/negotiations.py` | `test_outsiders`, `test_privacy_between_users`, `test_roles_and_ownership` |
| Suspension takes effect at once | `services/admin.py`: sessions deleted, tokens revoked, Keycloak user disabled | `test_suspension_takes_effect_at_once` |
| Password policy, lockout after 5 failures | realm `passwordPolicy`, `bruteForceProtected` | Register with a weak password, or fail the same account five times |

`dealrush-admin` is a separate Keycloak client for the backend. It has no login flow and holds only `manage-users`, `view-users` and `view-realm`.
The password grant and the implicit flow are off.

## 2. Application security

| Control | Where | See it |
|---|---|---|
| CSRF: double-submit token bound to the session, plus Origin allowlist | `core/csrf.py`, applied to every router in `main.py` | `test_csrf_rejects`, `test_csrf_token_of_another_session_is_refused` |
| WebSockets: Origin required, membership checked, session rechecked while open | `deps.py`, `services/realtime.py` | `test_websocket_requires_an_allowed_origin`, `test_outsiders_are_turned_away` |
| CORS allowlist, no wildcard | `main.py`, `CORS_ORIGINS` | `test_cors_refuses_other_origins` |
| Content Security Policy with a nonce per request; inline scripts blocked | `frontend/src/proxy.ts` for pages, `core/middleware.py` for the API | `curl -skI https://localhost/`, `test_security_headers_on_every_answer` |
| HSTS, nosniff, frame denial, Referrer-Policy, Permissions-Policy | `infra/nginx/snippets/headers-app.conf` | `smoke.sh` |
| Input validation, size limits | Pydantic schemas, `InputLimits` (256 KB) in `core/middleware.py`, 1 MB at Nginx | `test_invalid_projects_are_refused`, `test_body_limit` |
| SQL injection | SQLAlchemy with bound parameters in `repositories/` | |
| No open redirect after sign-in | `safe_next` in `core/security.py` | `test_no_open_redirect` |
| Errors reveal nothing internal | `main.py`, `RequestLog` in `core/middleware.py` | `test_unexpected_errors_leak_nothing` |
| Audit log: sign-ins, refusals, throttling, admin and contract actions | `services/audit.py`, table `audit_logs`, admin page "audit" | `test_audit_logs_and_dashboard` |
| Races cannot create two contracts | row locks in a fixed order, unique constraints | `test_concurrent_double_accept_creates_one_contract` |

Styles still allow inline attributes (`style-src 'unsafe-inline'`), which the interface components and charts need.

## 3. Redis: caching and rate limiting

**Caching** (`core/cache.py`). Public data only: project lists and details, freelancer pages, skills, platform statistics. Every entry has a TTL. A write
raises the version of its namespace after commit, so old entries are never read again.

```sh
curl -sk 'https://localhost/api/v1/projects' > /dev/null
docker compose exec redis redis-cli --scan --pattern 'cache*'
```

Tests: `test_list_is_cached_and_invalidated`, `test_cached_detail_never_leaks_viewer_fields`.

**Rate limits** (`core/ratelimit.py`). An atomic Lua script counts per window. Over the limit the answer is 429 with `Retry-After`.

| Limit | Allowed | Counted per |
|---|---|---|
| Credential submissions | 10 in 5 minutes | address |
| Starting a sign-in | 30 in 5 minutes | address |
| API in general | 240 a minute | user, or address when signed out |
| Proposals | 10 an hour | freelancer |
| Messages | 30 a minute | user |
| Offers | 20 in 10 minutes | user |
| Reports | 5 an hour | user |

```sh
for i in $(seq 250); do curl -sk -o /dev/null -w '%{http_code}\n' https://localhost/api/v1/stats; done | sort | uniq -c
```

The credential limit covers Keycloak's own forms: before Nginx forwards a submission it asks the backend (`auth_request` to `/api/internal/login-throttle`).
If the backend cannot answer, the submission is refused.

When Redis is down, requests are refused with 503 instead of skipping the checks (`test_redis_outage_fails_closed`).

## 4. Reverse proxy and HTTPS

Files: `infra/nginx/`. Everything here is checked by `smoke.sh`.

- **One entrance.** Only Nginx publishes ports. PostgreSQL, Redis, Keycloak, backend and frontend sit on internal networks: `docker compose ps`.
- **HTTPS only.** Port 80 redirects to the configured address. TLS 1.2 and 1.3 with forward-secret ciphers.
- **Certificate.** Generated at first start if none exists, unable to sign others. The README describes replacing it with one from Let's Encrypt.
- **Keycloak through an allowlist.** Only the `dealrush` realm and static files pass. Admin console, master realm, metrics and client registration answer 404, also for
  encoded, doubled or `;`-suffixed paths.
- **Internal API closed.** `/api/internal/` answers 404 from outside.
- **Client address.** `X-Forwarded-For` is overwritten, not extended, so nobody can choose the address they are limited by. The one exception is
  port 8444, which only the optional tunnel container can reach: there the address the tunnel adds is used.
- **Logs.** Access logs leave out query strings, which carry authorization codes. Nginx error logs can still contain one when a request fails.

HSTS is 5 minutes in `.env.example`, because a long value on `localhost` would force other local projects onto HTTPS. Use a year on a real domain.

## Containers and secrets

- Backend, frontend, Nginx and Keycloak run as unprivileged users without Linux capabilities. All containers forbid gaining privileges and have a memory limit.
- PostgreSQL has one user per application, and neither can connect to the other's database (`infra/postgres/init.sh`).
- Secrets come from `.env`, which Git ignores. Compose refuses to start when one is missing.

## Not covered

- Email addresses are not verified, and there is no second factor.
- Traffic between containers is plain HTTP on the internal Docker networks.
- Demo accounts and the secrets in `.env.example` are public. Replace both before any deployment, as described in the README.
- The Docker images use tags, not digests, and are not scanned automatically.
