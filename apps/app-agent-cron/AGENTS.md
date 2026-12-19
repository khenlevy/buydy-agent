# @buydy/app-agent-cron

The local Mac trading agent's runnable: launchd timers, the cycle, the SSH tunnel, and the release. The trace page is the separate app `@buydy/app-agent-web`, installed by `yarn release:agent-web`. This process does not import it. It starts `watchTrace.js` only when that launchd job is not loaded. It runs only on this Mac (`AGENT_DEPLOY_TARGET=local-mac`), as a consumer of Buydy (stocks-api agent gateway and the agent's own Mongo collections through the tunnel). It may trade real money on the `live` profile.

## Owns

- The cycle (`src/runTraderCycle.js`, `src/cycleContext.js`, `src/persistTraderCycle.js`) and its NDJSON audit trail.
- Launch and profile boot (`src/main.js`, `src/security/agentLaunchProfile.js`), the tunnel (`src/security/ensureAgentSshTunnel.js`), the zero-inbound check.
- The local Mac release and launchd plists (`src/release.js`, `src/deploy/releaseLocalMac/`). `bin`: `buydy-agent`, `buydy-agent-ctl`. Launchd labels stay `co.buydy.agent-scheduler-trader` (and `.paper` / `.sim`) so the loaded job is the same label. `packages/schedulers/agent-scheduler-trader` is a symlink to this app so that loaded job's program path still resolves. Do not remove the symlink while the live plist points at it.

## Rules

1. **Never stop, restart or release the live agent unless the owner asked for that step.** Read `.cursor/rules/local-agent-trader-control.mdc` (§0a profiles, §0b security and installability, §2a live gate) first.
2. **Consumer only.** No `@buydy/se-db`, `@buydy/se-disclosure-db`, `mongodb`, `mongoose`, or any app import (`yarn audit:code`, `agent_server_internal_import`). The trace page is a separate process. Agent state goes through `se-agent` `getAgentStateDb`.
3. **No roots of its own.** Paths come from `agentHome()` / `agentEnvFilePath()` (`se-agent-profile`) and `agentTraderLogDir()` (`se-agent`). Never `process.cwd()` or `../../..`.
4. **One choke point for orders.** Brokers come only from `se-agent` `resolveBrokerAdapter`; a live one is gated by `guardRealMoneyAdapter`.
5. **Tunnel and endpoints** go through `buildAgentSshArgs` and `assertLoopbackEndpoints`. Don't add ssh flags or forwards elsewhere.

## Verify

- `yarn workspace @buydy/app-agent-cron test`, plus `@buydy/se-agent` and `@buydy/se-agent-profile` when touched.
- After a release: `yarn release:agent:verify` (0 inbound ports, `timersRunning: true`).

<!-- ai-context:package-facts:start (generated, do not edit) -->
## Facts

- **Kind:** app (deployable), `apps/app-agent-cron`. Test: `yarn workspace @buydy/app-agent-cron test:unit`.
- **Depends on:** iso-opening-hours, se-agent, se-agent-profile, se-bybit, se-ibkr, se-index-catalog, se-logger, se-mongo, se-ollama, se-scheduler.
- **Used by:** nothing inside the repo.
- **Mongo collections named in src:** `agent_opportunity_index`, `tracked_indexes`.
- **Env vars read:** `AGENT_DEPLOY_MODE`, `AGENT_LOG_MAX_DAY_FILES`, `AGENT_LOG_MAX_FILE_BYTES`, `AGENT_PROFILE`.
- Static scan; whole graph in [WORKSPACE_MAP](../../docs/generated/WORKSPACE_MAP.md).
<!-- ai-context:package-facts:end -->
