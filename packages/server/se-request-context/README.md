# @buydy/se-request-context

Per-request context via Node **`AsyncLocalStorage`**, with optional Express middleware. Use to read **authenticated identity** (`getAuthPrincipal`) inside services without threading `req` everywhere.

## Trust model

- Values are **convenience copies** of data already established by your auth layer (e.g. `req.auth` after JWT verify). This package **does not** authenticate requests.
- **Authorization** (roles, ownership) must remain explicit; do not treat “principal exists” as “allowed to do X”.

## Security notes

- `setAuthPrincipal` stores a **frozen** snapshot so callers cannot mutate `sub` / `email` in place.
- Code that leaves the async context (`worker_threads`, some detached callbacks) may see **`getAuthPrincipal() === null`**. Pass `sub` (or full DTO) explicitly across those boundaries.
- Avoid logging full principals in high-volume production logs.

## Express usage

1. Mount **`createRequestContextMiddleware()`** early — immediately **after** `cookieParser` / `express.json` / `urlencoded`, and **before** rate limits and JWT middleware that calls `setAuthPrincipal` (or an `onAuthenticated` hook that does).

2. After JWT verification, call **`setAuthPrincipal(req.auth)`** (or wire `se-jwt`’s `onAuthenticated`).

See `apps/app-stocks-api` middleware wiring for a concrete example.

## API

- `createRequestContextMiddleware()` — Express middleware.
- `setAuthPrincipal(principal)`, `getAuthPrincipal()`, `requireAuthPrincipal()` — auth snapshot (throws `NoAuthPrincipalError` with `code: ERR_NO_AUTH_PRINCIPAL`).
- `runWithRequestContext(store, fn)` — tests / non-Express entrypoints.
- `getContextValue` / `setContextValue` — advanced; use `AUTH_PRINCIPAL_KEY` / `REQUEST_ID_KEY` from this package for custom keys.
