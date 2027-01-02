# @buydy/se-logger

The one logger for server code and the Mac agent. It writes one JSON line per call to stdout, which `docker logs` on the droplet keeps. Before printing, it masks anything that looks like a secret.

## Owns

- Levels: `debug` (only with `DEBUG_MODE=true`), `info`, `business`, `warn`, `error`. `business` is the normal level for job and pipeline events.
- `filterSensitiveData`, which every call goes through:
  - Keys matching `SENSITIVE_FIELDS` become `[REDACTED]`. This is substring matching, so `cacheKey`, `apiKey`, `sessionCount` and `tokenCount` are all hidden.
  - Any other string longer than 20 characters made only of `[A-Za-z0-9+/=_-]` becomes `[POTENTIAL_SECRET]`. The exceptions are values under the safe keys in `src/filterSensitiveData.js`: `action`, `reason`, `reasons`, `job`, `region`, `source`, `stopReason`, and the analytics ids.
- `redactConnectionUrl` and `logger.connection` for Mongo or HTTP URLs that carry credentials.

## Rules

1. **Every failure log has the three fields that make it findable:**
   - `action`: a camelCase event name, such as `eodhdRequestFailed`;
   - `reason`: a snake_case code, such as `quota_exhausted`;
   - the ids needed to look the item up.
   Codes go in `action` or `reason`. Under any other key a long code is masked.
2. **Keep meta flat.** Meta prints with `util.inspect` at depth 1, so a value nested two levels down prints as `[Object]`.
3. **Never pass a secret and rely on masking.** Redact first, as `se-eodhd/redactEodhdSecrets.js` does. Masking is the last line of defense, not the design.
4. **Adding a safe key is a security change.** Only add a key whose values can never be a token. A test in `tests/unit` must cover it.

## Gotchas

- An id that is long and alphanumeric, such as a Mongo ObjectId (24 hex characters), is masked under a key like `docId`. Log ids under a safe key, or keep them in the message text.
- `BU_LOG_TERMINAL_PRETTY=true` prints readable lines locally. Prod always writes JSON.

## Verify

- Run `yarn workspace @buydy/se-logger test:unit`.
- Change a mask, then read a real log line on the droplet: `docker logs --tail 50 <container> 2>&1`.

<!-- ai-context:package-facts:start (generated, do not edit) -->
## Facts

- **Kind:** server package, `packages/server/se-logger`. Test: `yarn workspace @buydy/se-logger test:unit`.
- **Depends on:** none.
- **Used by:** app-agent-cron, app-db, app-stocks-api, app-stocks-cron, dv-cd, dv-certificate, dv-code-audit, dv-disk, dv-docker, dv-env, dv-files, dv-monorepo, dv-nginx, dv-ssh, dv-symlink, se-ad-conversions, se-agent, se-agent-billing, se-agent-owner, se-bybit, se-content, se-db, se-disclosure-db, se-disclosure-logger, se-disclosure-sources, se-eodhd, se-etf-catalog, se-ibkr, se-list, se-mongo. A change here also runs their tests in pre-push (55 workspaces in all).
- **Mongo collections named in src:** none.
- **Env vars read:** `BU_LOG_TERMINAL_PRETTY`, `DEBUG_MODE`.
- Static scan; whole graph in [WORKSPACE_MAP](../../../docs/generated/WORKSPACE_MAP.md).
<!-- ai-context:package-facts:end -->
