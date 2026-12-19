# Buydy logging infrastructure (operator + AI reference)

Read this when triaging production behavior, onboarding, or improving log-driven workflows.

## Layers (what to import where)

| Package | Responsibility | Persistence |
|--------|------------------|-------------|
| **`@buydy/se-logger`** | Fast **stdout** JSON lines for all backend services. Shared daily file sink: `createDailyJsonFileSink` (`src/dailyJsonFileSink.js`) | Stdout is **container logs** (`docker logs`). The file sink is opt-in: disclosure and the local trader both call it. |
| **`@buydy/se-disclosure-logger`** | **Wraps** `se-logger` for disclosure scheduler apps. `src/disclosureFileSink.js` is the disclosure prefix/env around `createDailyJsonFileSink` | **Also** appends **NDJSON** under `DISCLOSURE_LOG_DIR` (default `/var/log/disclosure/disclosure-YYYY-MM-DD.log`) when the directory is writable. **`meta` is passed through `filterSensitiveData`** (same as stdout). **`debug` is not written to disk** unless `DEBUG_MODE=true`, matching stdout. Keeps `DISCLOSURE_LOG_MAX_DAY_FILES` (default 3) and deletes older day files. |

**`se-logger` does not write files.** Persistent disclosure logs on disk come from **`se-disclosure-logger`** (see `packages/server/se-disclosure-logger/src/index.js`).

Disclosure-specific vocabulary, jq examples, and post-deploy checklists live in **`.cursor/rules/disclosure-logging-triage.mdc`**.

### What persists as NDJSON vs stdout-only (monorepo)

| Code | Logger Import | **`DISCLOSURE_LOG_DIR` NDJSON** | Notes |
|------|----------------|--------------------------------|--------|
| **`app-disclosure-cron`** (consolidated prod) | `@buydy/se-disclosure-logger` | **Yes** (default mount) | **`yarn release:disclosure`** — main production disclosure process. |
| **`app-disclosure-cron-{no,eu,asia,uk,us,ca,au,ch}`** | same | **Yes**, per image/host dir | Alternate split deploys; same tee behavior. |
| **`run-once.js` / `run-enrich.js`** in those apps | same | **Yes** if directory writable | CLI / one-shot; path still `disclosure-YYYY-MM-DD.log`. |
| **`@buydy/se-disclosure-sources`** (`fetchLatest`) | **`ctx.logger` only** — no fixed import | NDJSON **only when** the runner injects **`se-disclosure-logger`** | Production **`startDisclosureScheduler`** passes that logger through **`makePullRunner`** → **`buildPullSourceContext`**. Tests often pass **`console`**. |
| **`@buydy/se-disclosure-runtime`**, **`@buydy/se-disclosure-puller`** | Caller-supplied **`logger`** | Same as caller | Wired from app entrypoints (`main.js`). |
| **`app-stocks-cron`**, **`app-stocks-api`**, other stock jobs | **`@buydy/se-logger`** | **No** (stdout / `docker logs` only) | e.g. **`disclosure-overlay`** lines correlate by time ↔ scheduler NDJSON. |

Operational rule: **`meta`**-rich NDJSON on disk requires the app entrypoint to use **`se-disclosure-logger`** (`main.js` / `run-once.js`). Importing **`se-logger` alone keeps stdout-only behavior.

## Funnel join keys (auth + attribution)

One visit can be followed across four places. These key names are identical in all of them.

| Key | Where it is written | Meaning |
|-----|---------------------|---------|
| `visitor_id` | Mixpanel events (all), edge nginx JSON log, API auth NDJSON, `auth_leads` | `buydy_vid` cookie on `.buydy.co`, one per browser |
| `attempt_id` | Mixpanel auth events, nginx (`X-Auth-Attempt-Id` header), API auth NDJSON, `auth_leads.lastAttemptId` | One Sign In / Register / Google click |
| `mixpanel_distinct_id` | Mixpanel, API auth NDJSON, `auth_leads` | Mixpanel anonymous id |
| `utm_*`, `referrer_domain`, `acquisition_channel`, `first_*` | Mixpanel events, API auth NDJSON, `auth_leads`, `registrationAttribution` on users | See `docs/MIXPANEL_TRACKING_PLAN.md` |

| Log | Path | Retention | Notes |
|-----|------|-----------|-------|
| API auth NDJSON | host `/opt/app-stocks-api/logs/auth/auth-YYYY-MM-DD.log` (container `/var/log/auth`) | `AUTH_AUDIT_LOG_MAX_DAY_FILES` (default 14) | `meta` = `buildAuthAttemptRecord` output. No raw email, no passwords |
| Edge nginx JSON | droplet `/var/log/nginx/buydy-access.json.log` | stock nginx logrotate | Written by `@buydy/dv-nginx` (`accessLogConf.js`). Logs `referer_host` only, never the query string |

```bash
# Everything one browser did at the edge today
ssh ${DO_DROPLET_HOST} "jq -c 'select(.visitor_id==\"<id>\")' /var/log/nginx/buydy-access.json.log"
# One auth attempt: edge request + API record (+ Mixpanel event with the same attempt_id)
ssh ${DO_DROPLET_HOST} "grep <attempt_id> /var/log/nginx/buydy-access.json.log /opt/app-stocks-api/logs/auth/auth-\$(date -u +%F).log"
# Traffic by source at the edge (works even when JS or Mixpanel is blocked)
ssh ${DO_DROPLET_HOST} "jq -r '[.utm_source,.ref,.referer_host]|map(select(.!=\"\"))|first // \"(direct)\"' /var/log/nginx/buydy-access.json.log | sort | uniq -c | sort -rn | head"
```

## `se-logger` code layout (`src/`)

| File | Role |
|------|------|
| `sensitiveFields.js` | Key substrings that trigger `[REDACTED]` on object values |
| `filterSensitiveData.js` | Recursive redaction + long “maybe secret” strings |
| `formatMessage.js` | `message` + shallow `util.inspect` of filtered meta |
| `redactConnectionUrl.js` | Userinfo redaction in URLs (shared with file tee) |
| `writeJsonLine.js` | `DEBUG_MODE` gate + single JSON line to stdout |
| `logger.js` | Public API: `debug`, `business`, `info`, `warn`, `error`, `safe`, `connection`, `log` |

Named exports **`redactConnectionUrl`** and **`filterSensitiveData`** are available for adapters (e.g. disclosure file logging) that must match stdout redaction rules.

## Environment

| Variable | Effect |
|----------|--------|
| `DEBUG_MODE=true` | Enables `debug()` in `se-logger` |
| `DISCLOSURE_LOG_DIR` | Directory for disclosure NDJSON files (`se-disclosure-logger` only) |
| `DISCLOSURE_LOG_MAX_FILE_BYTES` | (**File sink only**) Positive integer (`stat`/`Buffer` bytes): when the **next** appended line would make today’s `disclosure-YYYY-MM-DD.log` exceed this size, that file is **deleted** and a fresh empty file is used for the rest of the UTC day. **`0`/unset ⇒ no limit** (default). Typical: `104857600` (100 MiB). Wired in **`deployApp.js`** for disclosure schedulers when set on the release host. |
| `DISCLOSURE_LOG_MAX_DAY_FILES` | (**File sink only**) How many `disclosure-*.log` tails to retain (name-sort, newest kept). Default **3**, max clamp **365**. Unset ⇒ default. |

## Stdout line shape (`se-logger`)

One JSON object per line:

```json
{"time":"…","level":"info","message":"…"}
```

`message` is a **single string**: base text plus inline `util.inspect` of metadata (after redaction). There is **no** top-level `meta` field on stdout — parsers should treat `message` as human-oriented.

## File line shape (`se-disclosure-logger`)

NDJSON with optional structured `meta`:

```json
{"time":"…","level":"business","message":"fetchLatest done","meta":{"source":"newsweb","region":"no",…}}
```

Prefer these files for **jq**, agents, and strict filtering.

### Production droplet (after `yarn release:disclosure`)

Release wiring (`packages/dev/dv-cd/src/services/app/deployApp.js`) bind-mounts host NDJSON alongside the scheduler image (`--name <image>-app`):

| Image | Host directory (SSH `tail`, `scp`, `gzip`) |
|-------|------------------------------------------------|
| `app-disclosure-cron` | **`/opt/app-disclosure-cron/logs/disclosure/disclosure-YYYY-MM-DD.log`** |
| `app-disclosure-cron-<region>` (if deployed) | **`/opt/app-disclosure-cron-<region>/logs/disclosure/…`** |

Inside the container **`DISCLOSURE_LOG_DIR`** defaults to **`/var/log/disclosure`** on that mount. Operators can **`tail` directly on the droplet**:

```bash
ssh ${DO_DROPLET_HOST} 'tail -n 200 /opt/app-disclosure-cron/logs/disclosure/disclosure-$(date -u +%F).log'
```

Structured retention: **`DISCLOSURE_LOG_MAX_DAY_FILES`** prunes oldest daily files beyond the retained count (`disclosureFileSink.js`). Optionally cap a **single day’s** NDJSON growth with **`DISCLOSURE_LOG_MAX_FILE_BYTES`** (delete + recreate). Aggressive droplet cleanup still skips **`*/logs/disclosure/*`** (`scripts/cleanup-droplet-disk.js`, `packages/dev/dv-disk`).

## Stocks scanner (disclosure fundamentals merge)

Jobs such as **`syncDisclosureFundamentals`** and **`syncFundamentalsLargeCap`** use **`@buydy/se-logger`**. Production scanner containers typically **do not** mount `DISCLOSURE_LOG_DIR`, so **`disclosure-overlay`** / **`disclosure-overlay-summary`** lines are **`docker logs` / stdout only** (human-oriented `message` text as with all `se-logger` usage). Correlate with scheduler NDJSON by time and **`symbol`** if present in stdout metadata.

## EODHD HTTP cache (stocks scanner)

The scanner attaches **`attachHttpCache`** at bootstrap. Logs use the **`eodhd-cache`** prefix (stdout only):

- **`eodhd-cache bootstrap`** — cache attached / disabled / failed
- **`eodhd-cache summary`** — periodic hit-rate rollup (~5 min)
- **`eodhd-cache quota`** — daily 402 backoff

Mongo audit: **`eodhd_api_usage`** (every call, `isCached`) and **`eodhd_http_cache`** (stored responses).

**Prod drill:** `yarn cache:health --prod` · **`.cursor/rules/eodhd-cache-triage.mdc`**

## Reading NDJSON and judging health

### Canonical production path (droplet host)

After **`yarn release:disclosure`**, the **consolidated** scheduler container is normally **`app-disclosure-cron-app`**. Structured logs are readable **on the Droplet filesystem** without `docker exec`:

- **Host file:** **`/opt/app-disclosure-cron/logs/disclosure/disclosure-YYYY-MM-DD.log`** (UTC date in the filename).
- **Inside the container:** same file at **`${DISCLOSURE_LOG_DIR:-/var/log/disclosure}/disclosure-YYYY-MM-DD.log`** on the bind mount.

Quick pull:

```bash
ssh ${DO_DROPLET_HOST} 'tail -n 300 /opt/app-disclosure-cron/logs/disclosure/disclosure-$(date -u +%F).log'
```

Roll up counts and canned interpretation hints:

```bash
scp ${DO_DROPLET_HOST}:/opt/app-disclosure-cron/logs/disclosure/disclosure-$(date -u +%F).log /tmp/disclosure.ndjson
node scripts/summarize-disclosure-ndjson.js /tmp/disclosure.ndjson
```

### Good vs bad signals (short)

| Signal | Interpretation |
|--------|----------------|
| Repeated **`disclosure-source fetchLatest done`** with **`meta.mapped` > 0** | Sources are yielding rows Mongo will accept — **healthy**. |
| **`fetchLatest done`** with **`fetchedRaw` > 0** and **`mapped` === 0** (especially many ticks) | **Bad** — parse/map/filter drift, watermark trimming everything, or feed shape change — needs fixture/sample comparison. |
| **`fetchedRaw` === 0** over many ticks | Source empty, **`*_ENABLED` off**, URLs wrong, blocked HTTP, or empty API — pair with **`disclosure-source`** error lines (**`rssFeedFetchFailed`**, **`*misconfigured*`**, **`*UrlsMissing`**). |
| **`disclosure-source item skipped`** with same **`meta.reason`** | Systematic gap (missing URL, date, etc.); decide mapper vs documented limitation. |
| **`startup reclassification failed`** / **`post-ingest enrichment failed`** | Operational — read **`meta.error`** / **`meta.stack`** in NDJSON. |
| **`app-disclosure-cron running`** with **`started`** ≈ total regions | Bootstrap OK (**`meta.action`** `consolidatedSchedulersBootstrap`). |
| **`schedulerRegionStartRejected`** in **`meta.action`** | At least one region failed **`startDisclosureScheduler`** — read **`meta.error`**. |

Full triage matrix (next steps): **`.cursor/rules/disclosure-logging-triage.mdc`**.

### Thirty apex signals (`jq` on **`meta.action`**)

Rough priority order for “is disclosure healthy?”. **`node scripts/summarize-disclosure-ndjson.js`** prints **`top meta.action counts`**.

| # | **`meta.action`** | Role |
|---|-------------------|------|
| 1 | **`consolidatedSchedulersBootstrap`** | Consolidated boot — **`started`**, **`failed`**, **`regions`**. |
| 2 | **`globalEnrichmentScheduled`** | Timer for **`disclosure:global`** enrichment (**`intervalMs`**). |
| 3 | **`startupReclassificationSummary`** | Global / per-app reclass rollup (**`scanned`**, **`reclassified`**). |
| 4 | **`startupReclassification`** | *(warn)* boot reclass threw — **`meta.error`**. |
| 5 | **`reclassificationPass`** | Inner pass stats (**message** **`reclassification pass completed`**). |
| 6 | **`regionalSchedulerStarted`** | Split-image **`main`** (**`baseIntervalMs`**, **`sourceNames`**). |
| 7 | **`regionIngestDone`** | **Mongo ingest rollup** (**`new`**, **`duplicate`**, **`parsedFailed`**, **`region`**). |
| 8 | **`pullerParseFailed`** | XBRL/parser chain failed — **`meta.id`**, **`sourceName`**. |
| 9 | **`schedulerTickOverlapSkipped`** | Slow tick — next fired early (**backlog** symptom). |
| 10 | **`schedulerTickFailed`** | *(error)* ingest tick crashed. |
| 11 | **`httpHealthReport`** | Success/captcha/circuit ratio per **`source`**. |
| 12 | **`httpProtectionAlert`** | Captcha/circuit spike alert. |
| 13 | **`httpRetryWithRotation`** | Proxy rotate (**`reason`**: **`network_error`**, …). |
| 14 | **`httpCaptchaDetected`** | CAPTCHA body match. |
| 15 | **`httpCircuitStateChange`** | Breaker **`from`** → **`to`**. |
| 16 | **`fetchLatest`** | Source batch (**paired** **`disclosure-source fetchLatest started`** / **`done`**). |
| 17 | **`ingestionDisabled`** | Source **`_*_ENABLED`** off. |
| 18 | **`http_request`** | Low-level HTTP ok/failed (**`disclosure-sources`** adapters). |
| 19 | **`postIngestStarting`** \| **`postIngestFinished`** | Global extraction cycle + **`elapsedMs`**. |
| 20 | **`postIngestEnrichment`** | *(warn)* enrichment exception (**`phase`**, **`meta.error`**). |
| 21 | **`euronextLandingResolverDone`** | Landing-page resolver stats. |
| 22 | **`euronextLandingResolverCrashed`** | Resolver threw. |
| 23 | **`enrichmentCycleReclassification`** \| **`enrichmentCycleReclassificationFailed`** | Mid-cycle class uplift. |
| 24 | **`schedulerRegionStartRejected`** \| **`schedulerFatalAllRegionsRejected`** | Region worker failed / all dead. |
| 25 | **`runOnceStarting`** \| **`runOnceFinished`** | CLI **`run-once`**. |
| 26 | **`fundamentalsEnrichmentStarting`** \| **`fundamentalsEnrichmentFinished`** | Standalone fundamentals job. |
| 27 | **`rssFeedFetchFailed`** \| **`rnsRssFetchFailed`** | RSS transport failure. |
| 28 | **`euronextNoFeedUrlForRegion`** \| **`rnsRssUrlsMissing`** \| similar **`*UrlsMissing`** | Release env incomplete. |
| 29 | **`rnsCaptchaSkipped`** \| **`rssFeedCaptchaSkipped`** \| **`bundesanzeigerCaptchaSkipped`** | Blocking / bot wall. |
| 30 | *(no **`meta.action`; use **`message`==**`disclosure-source item skipped`**)* | **`meta.reason`** = systematic row drop — aggregate with **`jq`**. |

**Cross-service:** **`disclosure-overlay`** (fundamentals merge) lives in **scanner stdout** only — see table earlier in this doc.

---

## `disclosure-sources` (`disclosureSourceLog.js`)

Emits stable English **`message`** strings with structured fields in **`meta`**. The package does **not** fix a concrete logger dependency: **`ctx.logger`** is injected by the scheduler (**`@buydy/se-disclosure-logger`** in production so NDJSON persists). Tests commonly pass **`console`**.

Aggregate a copied NDJSON file:

```bash
node scripts/summarize-disclosure-ndjson.js /path/to/disclosure-YYYY-MM-DD.log
```

## Daily triage habit

1. **Disclosure NDJSON on droplet — host bind mount:** `ssh ${DO_DROPLET_HOST} 'tail -n 200 /opt/app-disclosure-cron/logs/disclosure/disclosure-$(date -u +%F).log'` — see **`packages/server/se-logger/LOGGING_INFRA.md`**. Optional **`docker exec app-disclosure-cron-app`** still works. Summarize copied files: **`node scripts/summarize-disclosure-ndjson.js <file>`**.
2. **Scanner / API** — `docker logs`; grep **`level`** / failures; disclosure merge grep **`disclosure-overlay`** on **`app-stocks-cron-app`**.
3. When changing logging, extend **`packages/server/se-logger/tests/unit/logger.test.js`** so redaction regressions are caught.
