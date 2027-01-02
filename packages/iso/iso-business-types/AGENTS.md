# @buydy/iso-business-types

Buydy's shared vocabulary, for server and browser alike. It holds the metric catalog, the scanner job list and order, job settings, percentile rules, and the helpers that compare values from prod.

## Owns

- **Metrics:**
  - `src/metrics.json` holds the 80 metric definitions (`id`, `category`, `type`, `unit`, `precision`, `validation`).
  - The id families live in `*MetricIds.js`.
  - The heatmap plan and eligibility live in `stockHeatmap*.js`.
- **Jobs:**
  - `src/jobTypes.json` holds job metadata. It is JSON only, with no functions.
  - `getStocksCycleWorkflow()` in `src/cycleWorkflow.js` sets the scanner cycle order.
  - `getJobConfig()` and `JOB_CONFIG` in `src/jobConfig.js` hold the job settings, for example `LARGE_CAP_THRESHOLD` = $1B.
- **Percentiles:**
  - `src/percentileRules.js` sets the minimum sample (10, or 5 for sparse metrics), which sectors skip P/E, and which metrics are inverted.
  - `peerPercentileMath.js` and `percentileTransform.js` do the math.
- **Prod value helpers:**
  - `listingTypes.js`: EODHD sends "Common Stock" and Buydy stores "COMMON STOCK".
  - `listingExchange.js` and `symbolEodhdToYahoo.js`.

## Rules

1. **Compare prod values through these helpers, never with a literal.** Use `isCommonStock(type)`, not `type === "Common Stock"`. A guessed literal once failed 69 of 69 rows. A new prod enumeration gets a constant or helper here, with a test that uses values sampled from prod.
2. **This package must run in the browser.** No Node built-ins and no server packages. Guard any `process` access, as `isPeDebugEnabled` in `peerPercentileMath.js` does. Server-only logic goes in an `se-*` package.
3. **A metric id is a contract.** It is stored in `metrics`, read by the API, shown in heatmaps, and tracked in Mixpanel. To rename or remove one, migrate the stored data and every consumer in the same change.
4. **Changing the workflow order changes prod.** Every job must run after the jobs whose output it reads, as the job table in `docs/INFRASTRUCTURE_MAP.md` shows. A cycle resumes by workflow position, so reordering moves where a running cycle picks up.

## Gotchas

- 28 workspaces depend on this one. A change here runs all their tests in pre-push.
- `getJobsMapByType()` returns metadata. Nothing in it can execute a job.

## Verify

- Run `yarn workspace @buydy/iso-business-types test:unit`.
- For metric or workflow changes, also run `yarn workspace @buydy/app-stocks-cron test:unit` (it includes the metric registry contract test).

<!-- ai-context:package-facts:start (generated, do not edit) -->
## Facts

- **Kind:** shared package (server and browser), `packages/iso/iso-business-types`. Test: `yarn workspace @buydy/iso-business-types test:unit`.
- **Depends on:** iso-js, iso-opening-hours.
- **Used by:** app-agent-web, app-stocks-api, app-stocks-cron, app-stocks-web, cl-heatmap, cl-indexes, cl-slider, iso-mongo, se-agent, se-agent-billing, se-agent-gateway, se-db, se-disclosure-esef, se-disclosure-xbrl, se-eodhd, se-etf-catalog. A change here also runs their tests in pre-push (35 workspaces in all).
- **Mongo collections named in src:** `heatmap_coverage_state`.
- **Env vars read:** none.
- Static scan; whole graph in [WORKSPACE_MAP](../../../docs/generated/WORKSPACE_MAP.md).
<!-- ai-context:package-facts:end -->
