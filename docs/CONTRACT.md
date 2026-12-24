# DealRush build contract

The source of truth shared by frontend, backend and infrastructure. Response shapes are in
`frontend/src/lib/types.ts`, tables in `backend/app/models.py`. If something here must change, change it here too.

## 1. Topology

Only Nginx publishes ports. `https://localhost` (PUBLIC_URL) routes:

| Path | Goes to |
|---|---|
| `/api/` (incl. WebSocket `/api/v1/ws/`) | `backend:8000`, path unchanged |
| `/auth/` | `keycloak:8080`, path unchanged (KC_HTTP_RELATIVE_PATH=/auth). Admin console and master realm blocked publicly |
| `/api/internal/` | 404 publicly |
| everything else | `frontend:3000` |

Services: `postgres` (17-alpine, databases `dealrush` and `keycloak`), `redis` (7-alpine, password, AOF), `keycloak` (26.4),
`migrate` (one-shot: `alembic upgrade head`, then `python -m app.seed`, which no-ops unless SEED_DEMO_DATA=true and is idempotent),
`backend` (uvicorn, non-root), `frontend` (Next standalone, non-root), `nginx` (custom image, generates a self-signed
certificate into a volume when none exists). Backend health: `GET /api/health` (liveness), `GET /api/health/ready` (database + Redis).

Backend env vars are the upper-case names of the fields in `backend/app/core/config.py`. Compose assembles them from `.env`.

## 2. Authentication

Backend-for-frontend. The browser never sees a token.

- `GET /api/v1/auth/login?next=/path&mode=login|register`: state, nonce and PKCE S256 verifier stored in Redis (10 min, single use), state bound to the browser with a short-lived cookie, 302 to Keycloak at `{PUBLIC_URL}/auth/...`. `next` must be a local path. `register` goes to the Keycloak registration page.
- `GET /api/v1/auth/callback`: exchanges the code on the internal URL, validates the ID token including nonce, upserts `users`, creates the session, 302 to `next`, or `/onboarding` when role is null. A failed sign-in lands on `/?auth_error=<code>`: `login_expired`, `login_cancelled`, `login_failed`, `account_suspended`, `account_conflict`, `role_mismatch`, `auth_unavailable`.
- Session: opaque random id in cookie `__Host-dr_session` (HttpOnly, Secure, SameSite=Lax, Path=/). Redis stores tokens encrypted, keyed by a hash of the id. Near-expiry access tokens are refreshed under a Redis lock; Keycloak rotates refresh tokens and refuses reuse. A failed refresh ends the session.
- CSRF: cookie `__Host-dr_csrf` (readable by JS, bound to the session). Every cookie-authenticated POST/PUT/PATCH/DELETE needs the same value in `X-CSRF-Token`, plus an allowed `Origin` when present. Otherwise 403 `csrf_failed`.
- `Authorization: Bearer <JWT>` is also accepted (API clients, tests), no CSRF needed. Both paths use one validator: RS256 signature through JWKS, issuer, audience `dealrush-api`, expiry, revocation list.
- The role comes from the token's `realm_access.roles` and must equal `users.role`. `users.status = suspended` gives 403 `account_suspended`.
- `POST /auth/logout` (204): deletes the session, revokes tokens at Keycloak. `GET /auth/sessions` -> SessionInfo[]; `DELETE /auth/sessions/{id}`; `DELETE /auth/sessions` (all others).
- Keycloak realm `dealrush`, realm roles client, freelancer, admin. Clients: `dealrush-web` (confidential, code flow, PKCE S256 required, audience mapper `dealrush-api`, no direct grants), `dealrush-admin` (service account only: manage-users, view-users, view-realm). Brute-force protection on. Credential posts to Keycloak are throttled per IP: Nginx `auth_request` -> `GET /api/internal/login-throttle` (204, or 403 when over the limit) and Nginx turns that 403 into 429.
- Google sign-in is an optional Keycloak identity provider, off unless credentials are provided in `.env`.

Demo accounts, password `DealRush!2026` (development realm only). The Keycloak user id equals `users.id`:

| Email | Name | Role | id |
|---|---|---|---|
| client@dealrush.dev | Maya Bennett | client | 00000000-0000-4000-8000-000000000001 |
| client2@dealrush.dev | Oscar Lind | client | 00000000-0000-4000-8000-000000000002 |
| freelancer@dealrush.dev | Liam Justin | freelancer | 00000000-0000-4000-8000-000000000011 |
| freelancer2@dealrush.dev | Amara Osei | freelancer | 00000000-0000-4000-8000-000000000012 |
| freelancer3@dealrush.dev | Kenji Mori | freelancer | 00000000-0000-4000-8000-000000000013 |
| admin@dealrush.dev | Rosa Almeida | admin | 00000000-0000-4000-8000-000000000099 |

## 3. API (prefix `/api/v1`)

Lists take `page` (1) and `page_size` (12, max 50) and return `Page<T>` unless marked `[]`. Creates return 201.
Someone else's resource is 404; wrong role is 403. Admins may read but not act as a party.

**users** (backend A)
- `GET /me` -> Me (401 when signed out). `POST /me/onboarding` `{role: client|freelancer, display_name}` -> Me; once only (409), assigns the realm role in Keycloak, refreshes the session token, creates the profile. `PATCH /me` `{display_name?}`
- `GET|PUT /me/freelancer-profile` `{headline, bio, hourly_rate, location, portfolio_url, skill_ids[]}`; `GET|PUT /me/client-profile` `{company_name, bio, location, website}`
- `GET /freelancers?q&skill` (public, Page<FreelancerProfile>), `GET /freelancers/{user_id}` (public, cached), `GET /skills` -> Skill[]

**admin** (backend A, role admin)
- `GET /admin/dashboard`, `GET /admin/users?q&role&status`, `POST /admin/users/{id}/suspend` and `/activate` -> AdminUser (not self; suspending ends sessions and disables the Keycloak user)
- `GET /admin/projects?q&status` -> Page<ProjectSummary>, `POST /admin/projects/{id}/remove` and `/restore` (removed <-> open only)
- `GET /admin/reports?status` -> Page<Report>, `POST /admin/reports/{id}/resolve` and `/dismiss`, `GET /admin/audit-logs?action&severity` -> Page<AuditLog>

**projects** (backend B)
- `GET /projects?q&category&budget_min&budget_max&skills=slug,slug&sort=newest|budget_high|budget_low` (public, open only, cached), `GET /projects/featured` (public, 6, `[]`), `GET /stats` -> PlatformStats (public, cached)
- `GET /projects/mine?status` (client), `POST /projects` `{title, summary, description, category, budget_min, budget_max, deadline, skill_ids[], status: draft|open}`, `PATCH /projects/{id}` (owner, draft or open; price and category frozen once proposals exist), `POST /projects/{id}/publish`, `POST /projects/{id}/cancel` (no contract yet)
- `GET /projects/{id}` -> ProjectDetail (public when open; otherwise the owner, its proposers, admin), `POST /projects/{id}/report` `{reason}` -> 201

**proposals** (backend B)
- `POST /projects/{id}/proposals` `{price, delivery_days, cover_letter}` (freelancer, open project, one each), `GET /projects/{id}/proposals?sort=newest|price|delivery` -> Page<Proposal> (owner)
- `GET /proposals/mine?status` (freelancer), `GET /proposals/{id}`, `PATCH /proposals/{id}` and `POST /proposals/{id}/withdraw` (only while submitted)
- Owner: `POST /proposals/{id}/reject` -> Proposal; `POST /proposals/{id}/invite` -> NegotiationDetail; `POST /proposals/{id}/accept` -> NegotiationDetail

**negotiations** (backend B)
- `GET /negotiations?status` -> Page<NegotiationSummary>, `GET /negotiations/{id}`
- `POST /negotiations/{id}/messages` `{body}` (max 2000), `POST /negotiations/{id}/offers` `{amount, delivery_days, note, is_final}`
- `POST /negotiations/{id}/offers/{offer_id}/accept` and `/reject` -> NegotiationDetail, `POST /negotiations/{id}/leave` -> NegotiationDetail
- `WS /ws/negotiations/{id}`: cookie session plus Origin check, membership check, session rechecked at least every 60 s. Writes go through the same service as REST. Fan-out through Redis pub/sub after commit.

**contracts** (backend B)
- `GET /contracts?status`, `GET /contracts/{id}`, `POST /contracts/{id}/milestones/{mid}/submit` (freelancer), `/approve` and `/request-changes` (client)
- `POST /contracts/{id}/submit` (freelancer, all milestones approved), `POST /contracts/{id}/complete` and `/request-changes` (client, contract submitted). All return Contract.

**notifications and dashboards** (backend B)
- `GET /notifications?unread=true`, `GET /notifications/unread-count` -> `{count}`, `POST /notifications/{id}/read`, `POST /notifications/read-all` (204)
- `GET /dashboard/client`, `GET /dashboard/freelancer`

## 4. Business rules

1. Inviting a proposal opens a negotiation for NEGOTIATION_HOURS and sets the proposal to `negotiating`.
2. One pending offer per negotiation. A new offer supersedes the pending one. Submitting an offer records the sender's own acceptance.
3. Only a `is_final` offer can be accepted, and only by the other party. Ordinary counteroffers are answered with another offer or a rejection. Rejecting an offer leaves the negotiation active; leaving ends it as `rejected`.
4. Accepting a proposal directly opens a negotiation holding a final offer at the proposal's terms, accepted by the client. The freelancer still has to accept, so a contract always has two explicit acceptances.
5. When both acceptance timestamps are set, one transaction (project row locked, then negotiation row) marks the offer `accepted`, negotiation `agreed`, proposal `accepted`, project `in_progress`, creates the contract and three milestones (30/40/30 %, last one absorbs rounding), rejects the other proposals, cancels the other negotiations and notifies everyone. Unique constraints back this up.
6. Expiry is enforced on every write by comparing `expires_at`, and a background sweep (Redis lock) marks expired negotiations and sends `deadline_approaching` 48 h before contract deadlines, once.
7. When a negotiation ends without agreement its proposal returns to `submitted` (expired, cancelled) or becomes `rejected`. A re-invite reuses the same negotiation row with a new expiry.
8. Completing a contract sets the project `completed`. Money is recorded, not moved: there is no payment processing.

## 5. Rate limits

Defined in `backend/app/core/ratelimit.py`. 429 with `Retry-After` and code `rate_limited`.

## 6. Security headers

Nginx sets HSTS, X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy and Permissions-Policy on everything except where Keycloak
needs its own. CSP comes from the application that renders: Next.js (per-request nonce) for pages, FastAPI for the API. FastAPI also sets the other headers so
they can be tested without Nginx; Nginx hides upstream duplicates.
