# @buydy/app-agent-web

The trading agent's trace page (`trace.html`, `trace.txt`, `trace-status.json`). It runs only on this Mac, as its own launchd job (`co.buydy.app-agent-web`) executing the existing `src/watchTrace.js`. `yarn release:agent-web` installs that job. There is no Dockerfile and no droplet target.

## Owns

- The page (`src/trace/`, `src/renderAgentTrace.js`, `src/renderTransactions.js`) and the loopback file server (`src/traceStatusServer.js`, profile trace port, live `3927`).
- `yarn agent:trace` (`src/trace.js`). `bin`: `buydy-agent-trace`.

## Rules

1. **Local only.** `deployConfig.js` sets `target: local-mac`. `src/release.js` refuses any other target (`agent_local_only`). `yarn release` runs `yarn release:agent-web` on this Mac and does not build a container.
2. **No unit tests.** `buydy.unitTests` is `false`. Do not add `tests/unit`. The monorepo check fails if a file appears there.
3. **The trader's files stay in `app-agent-cron`.** Read them only through `src/traderFiles.js`.

## Verify

- Look at the rendered page (`yarn agent:trace`, then the loopback trace port). This app has no unit tests.
- `yarn workspace @buydy/app-agent-cron test` when the refresh call or the trader files change.

<!-- ai-context:package-facts:start (generated, do not edit) -->
## Facts

- **Kind:** app (deployable), `apps/app-agent-web`. Test: none.
- **Depends on:** cl-status-pill, cl-table, iso-business-types, iso-opening-hours, se-agent, se-agent-profile.
- **Used by:** app-agent-cron. A change here also runs their tests in pre-push (2 workspaces in all).
- **Mongo collections named in src:** none.
- **Env vars read:** none.
- Static scan; whole graph in [WORKSPACE_MAP](../../docs/generated/WORKSPACE_MAP.md).
<!-- ai-context:package-facts:end -->
