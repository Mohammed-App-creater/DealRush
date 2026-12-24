# Architecture

## Topology

```mermaid
flowchart LR
  browser([Browser])
  google([Google, optional])
  subgraph docker[Docker Compose]
    nginx[Nginx<br/>TLS, headers, routing]
    subgraph web[network web, internal]
      frontend[Next.js<br/>:3000]
      backend[FastAPI<br/>:8000]
      keycloak[Keycloak<br/>:8080]
    end
    subgraph data[network data, internal]
      migrate[migrate<br/>one-shot]
      postgres[(PostgreSQL<br/>dealrush, keycloak)]
      redis[(Redis)]
    end
  end
  browser -- "HTTPS / WSS :443" --> nginx
  nginx -- "/" --> frontend
  nginx -- "/api/" --> backend
  nginx -- "/auth/" --> keycloak
  backend --> postgres & redis
  backend -- "tokens, JWKS, admin API" --> keycloak
  keycloak --> postgres
  migrate --> postgres
  migrate --> redis
  keycloak -.-> google
```

Nginx is the only container with published ports. `web` and `data` have no route to the internet or the host. The frontend has no route to
the databases. Keycloak is also on `egress`, which exists for the optional Google sign-in.

Start order is enforced by health checks: PostgreSQL and Redis, then Keycloak and `migrate` (schema, then demo data), then
backend, frontend and finally Nginx.

## Backend layers

Routes -> controllers -> services -> repositories -> database.

- `routes/` maps paths to controllers. `main.py` attaches `get_principal` to every `/api/v1` router, so authentication, CSRF and the general
  rate limit cannot be left off one route.
- `controllers/` translate HTTP to a service call. Role requirements are typed dependencies from `deps.py` (`ClientUser`, `FreelancerUser`, `AdminUser`).
- `services/` hold the rules, own the transaction and decide who may touch which row.
- `repositories/` hold the queries.
- `core/` holds configuration, sessions, token validation, cache, rate limits and middleware.

## Signing in

The backend is the OpenID Connect client. The browser gets an opaque cookie and never a token.

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant N as Nginx
  participant A as FastAPI
  participant R as Redis
  participant K as Keycloak
  B->>A: GET /api/v1/auth/login
  A->>R: store nonce, PKCE verifier, next (10 min, keyed by hash of state)
  A-->>B: 302 to Keycloak with state, nonce, S256 challenge, plus a binding cookie
  B->>K: login page
  B->>N: POST credentials
  N->>A: auth_request /api/internal/login-throttle
  A->>R: count attempts for this address
  A-->>N: 204, or 403 which Nginx turns into 429
  N->>K: forward credentials
  K-->>B: 302 to /api/v1/auth/callback?code&state
  B->>A: callback
  A->>R: GETDEL login state, compare binding
  A->>K: exchange code + verifier + client secret (internal network)
  K-->>A: access, refresh and ID token
  A->>A: verify signatures, issuer, audience, expiry, nonce
  A->>R: save session, tokens encrypted, keyed by hash of the cookie
  A-->>B: 302 + session cookie (HttpOnly) + CSRF cookie
```

On later requests the backend loads the session, refreshes the access token when it has under 30 seconds left and validates it like any Bearer token.
Keycloak accepts each refresh token once, so a Redis lock makes sure that exactly one of several parallel requests spends it.

## From negotiation to contract

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant A as FastAPI
  participant P as PostgreSQL
  participant R as Redis pub/sub
  participant F as Freelancer
  C->>A: POST /proposals/{id}/invite
  A->>P: open negotiation (48 h), proposal = negotiating
  C->>A: WebSocket /ws/negotiations/{id}
  F->>A: WebSocket /ws/negotiations/{id}
  F->>A: POST /offers (counteroffer)
  A->>P: supersede pending offer, insert new one, commit
  A->>R: publish
  R-->>C: offer event
  C->>A: POST /offers (is_final, carries the client's acceptance)
  A->>P: commit
  A->>R: publish
  R-->>F: offer event
  F->>A: POST /offers/{id}/accept
  A->>P: lock project, then negotiation
  Note over A,P: one transaction: offer accepted, negotiation agreed,<br/>proposal accepted, project in progress, contract and<br/>three milestones created, other proposals rejected,<br/>other negotiations cancelled, notifications, audit entry
  A->>R: publish after commit
  R-->>C: status event with contract id
  R-->>F: status event with contract id
```

- Locks are always taken in the same order: project, negotiation, proposals. Two simultaneous acceptances cannot both win, and unique constraints back
  that up.
- Expiry is checked on every write. A background sweep (`services/scheduler.py`) closes overdue rooms and sends deadline notices.
- Events are published only after commit. A lost event is not a lost write: the client fetches again when it reconnects.
- WebSocket fan-out goes through Redis, so it works with more than one backend process.

## Data model

```mermaid
erDiagram
  users ||--o| freelancer_profiles : has
  users ||--o| client_profiles : has
  freelancer_profiles }o--o{ skills : lists
  projects }o--o{ skills : needs
  users ||--o{ projects : publishes
  projects ||--o{ proposals : receives
  users ||--o{ proposals : sends
  proposals ||--o| negotiations : opens
  negotiations ||--o{ negotiation_messages : contains
  negotiations ||--o{ offers : contains
  negotiations ||--o| contracts : "ends in"
  projects ||--o| contracts : "fulfilled by"
  contracts ||--o{ milestones : "split into"
  users ||--o{ notifications : receives
  projects ||--o{ reports : "reported in"
  users ||--o{ audit_logs : causes
```

`backend/app/models.py` is the definition; Alembic migrations create it. Constraints carry the rules that must never break: one proposal per freelancer
and project, at most one pending offer per negotiation (partial unique index), positive amounts, valid budget range.

Keycloak owns credentials and has its own database and database user. `users.id` equals the Keycloak user id.

## What is in Redis

| Key | Content | Lifetime |
|---|---|---|
| `session:*`, `user_sessions:*` | sessions with encrypted tokens | 8 h |
| `login:*` | pending sign-ins | 10 min, single use |
| `revoked:*` | revoked token, session and user ids | longer than any access token |
| `rl:*` | rate limit counters | the window |
| `cache:*`, `cachever:*` | public responses and namespace versions | 60 s to 1 h |
| `lock:*` | refresh and sweep locks | seconds |
| `presence:*`, channel `negotiation:*` | who is in a room, live events | seconds |
