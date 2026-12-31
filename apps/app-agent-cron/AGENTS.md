# @buydy/app-agent-cron

The local Mac trading agent's runnable: launchd timers, the cycle, the SSH tunnel, and the release. The trace page is the separate app `@buydy/app-agent-web`, installed by `yarn release:agent-web`. This process does not import it. It starts `watchTrace.js` only when that launchd job is not loaded. **The live agent is always the client install (`~/.buydy-agent`, customer mode), on Khen's Mac too; it updates itself after each push to main that publishes.** Owner mode is for the repo-run dev profiles (`sim`, `paper`) on this Mac (`AGENT_DEPLOY_TARGET=local-mac`), as a consumer of Buydy. Every product read (research tools, the opportunity index, seat readings, index touch, dossier lines, snapshot composites) goes over HTTP to the stocks API (`/api/v1/agent/v1/market`), never to product Mongo, in owner and customer mode alike. Mongo holds only the agent's own state (journal, research cases, paper trades). It may trade real money on the `live` profile.

Customer mode starts at `launcher.mjs`. The launcher owns the tray, polls the public `release.json`, and spawns the worker `start.mjs`. The worker loads `.env` through `bootCustomerProcess`, starts the loopback UI, then the paper trader. It does not open the SSH tunnel and does not use launchd.

## Owns

- The cycle (`src/runTraderCycle.js`, `src/cycleContext.js`, `src/persistTraderCycle.js`) and its NDJSON audit trail.
- Launch and profile boot (`src/main.js`, `src/security/agentLaunchProfile.js`), the tunnel (`src/security/ensureAgentSshTunnel.js`), the zero-inbound check.
- Customer boot (`launcher.mjs`, `start.mjs`, `src/customerBootstrap.js`, `src/customerEnv.js`, `src/customerPreflight.js`, `src/customerTrader.js`, `src/trayAdapter.mjs`). Public start is `yarn start` → `launcher.mjs`. The tray menu is the agent menu from `se-agent` `agentMenuItems`, read from the worker's `/api/menu` every 10 seconds. There is no status row: the Buydy item carries the status. Its dot is green while running, orange while paused or updating, red when the agent is not running or failing, and its tooltip is the status line. Signed out it is Buydy Login; signed in it is Buydy Logged In, disabled. Then Broker Login (Broker Logged In, disabled with a green dot, once signed in), Buydy Agent UI, Buydy UI, Start/Pause, Quit. The agent page shows the same items. The launcher checks for updates every 60 seconds, so there is no Check for Updates. Updates are staged by `se-agent-update`. Drain goes through `se-agent` `drainTrader`. Paths come from `se-agent-profile`.
- `src/deploy/liveClient.js`: start, stop and status of the live client install (`yarn agent:start:prod`, `yarn agent:stop`, `yarn release:agent:verify`). It never installs or updates.
- The local Mac release and launchd plists (`src/release.js`, `src/deploy/releaseLocalMac/`). `bin`: `buydy-agent`, `buydy-agent-ctl`. Launchd labels stay `co.buydy.agent-scheduler-trader` (and `.paper` / `.sim`) so the loaded job is the same label. `packages/schedulers/agent-scheduler-trader` is a symlink to this app so that loaded job's program path still resolves. Do not remove the symlink while the live plist points at it.

## Rules

1. **Never stop, restart or release the live agent unless the owner asked for that step.** Read `.cursor/rules/local-agent-trader-control.mdc` (§0a profiles, §0b security and installability, §2a live gate) first.
2. **Consumer only.** No `@buydy/se-db`, `@buydy/se-disclosure-db`, `mongodb`, `mongoose`, or any app import (`yarn audit:code`, `agent_server_internal_import`). The trace page is a separate process. Agent state goes through `se-agent` `getAgentStateDb`.
3. **No roots of its own.** Paths come from `agentHome()` / `agentEnvFilePath()` (`se-agent-profile`) and `agentTraderLogDir()` (`se-agent`). Never `process.cwd()` or `../../..`.
4. **One choke point for orders.** Brokers come only from `se-agent` `resolveBrokerAdapter`; a live one is gated by `guardRealMoneyAdapter`.
5. **Tunnel and endpoints** go through `buildAgentSshArgs` and `assertLoopbackEndpoints`. Don't add ssh flags or forwards elsewhere.

## Verify

- `yarn workspace @buydy/app-agent-cron test`, plus `@buydy/se-agent` and `@buydy/se-agent-profile` when touched.
- After a merge that publishes: `yarn release:agent:verify` (`ok: true`, `upToDate: true`).

<!-- ai-context:package-facts:start (generated, do not edit) -->
## Facts

- **Kind:** app (deployable), `apps/app-agent-cron`. Test: `yarn workspace @buydy/app-agent-cron test:unit`.
- **Depends on:** iso-opening-hours, se-agent, se-agent-profile, se-agent-update, se-bybit, se-ibkr, se-index-catalog, se-logger, se-ollama, se-scheduler.
- **Used by:** nothing inside the repo.
- **Mongo collections named in src:** none.
- **Env vars read:** `AGENT_DEPLOY_MODE`, `AGENT_LOG_MAX_DAY_FILES`, `AGENT_LOG_MAX_FILE_BYTES`, `BUYDY_AGENT_CODE`, `BUYDY_AGENT_HOME`, `BUYDY_AGENT_INSTALL`, `BUYDY_AGENT_NODE_REEXEC`, `HEADLESS`, `STOCKS_AGENT_ACCESS_TOKEN`, `STOCKS_API_URL`.
- Static scan; whole graph in [WORKSPACE_MAP](../../docs/generated/WORKSPACE_MAP.md).
<!-- ai-context:package-facts:end -->
