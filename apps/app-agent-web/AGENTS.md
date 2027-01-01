# @buydy/app-agent-web

The trading agent's trace page (`trace.html`, `trace.txt`, `trace-status.json`). The live agent is a client install, on Khen's Mac too, and serves the page itself; `yarn release:agent-web` refuses live (`live_runs_as_client_install`). A repo-run dev trader starts `src/watchTrace.js`. A client install serves the same page from `src/agentServer.js`, with a controls strip on top: the tray's menu items, the local health, the update status, and masked settings. There is one agent page, never a second client app. There is no Dockerfile and no droplet target.

## Owns

- The page (`src/trace/`, `src/renderAgentTrace.js`, `src/renderTransactions.js`) and the one loopback server (`src/agentServer.js`, profile trace port, live `3927`). `src/traceRenderer.js` re-renders the page on every log write for both modes.
- The client Status view (`src/trace/controlsView.js`, `src/machineStatus.js`, `src/customerSettings.js`, `src/agentConnect.js`), served by `src/agentServer.js` only when `controls` is on (the owner's trace process turns it off). It binds `127.0.0.1` only. Secrets and URL passwords render as `[set]`. Registration posts the 3-month agent token to `/api/agent-connect`. `/` and `/trace` serve the trace page; `/controls` serves the Status tab (agent state and actions, connections, RAM and CPU of the agent, Ollama and the loaded model, settings) that the page script fills; the owner's trace server answers 404 there, so the tab stays hidden; `/api/menu` serves the agent menu (`se-agent` `agentMenuItems`) that the strip and the launcher's tray both draw. Updates apply on their own, so there is no Check for Updates.
- The Portfolio tab (`src/trace/portfolioView.js`): totals, performance, holdings and orders. Performance is IBKR's own time-weighted series and never account value over cost. Day change, dividends and performance come from `portfolio.json`, which the trader writes after a pass (`app-agent-cron` `src/portfolioFile.js`, display only, one `/pa/performance` call an hour because IBKR allows one per 15 minutes).
- The Plan tab (`src/trace/planView.js`, `/api/plan`): the customer's real results since the agent first connected, from `portfolio.json`'s IBKR daily series, the free months' dates from Buydy (`se-agent` `readBuydyAgentAccess`, the stocks API `/state/access`, which answers a frozen token too), and the two plan prices from `@buydy/iso-business-types/agentPlans`. Customers see the plans once `AGENT_PLANS_LIVE` is on; the owner's page always does. A frozen plan's Choose button opens the payment page with `?plan=`.
- `yarn agent:trace` (`src/trace.js`). `bin`: `buydy-agent-trace`.

## Rules

1. **Local only.** `deployConfig.js` sets `target: local-mac`. `src/release.js` refuses any other target (`agent_local_only`). `yarn release` does not include it. The customer server also binds loopback only.
2. **The trader's files stay in `app-agent-cron`.** Read them only through `src/traderFiles.js`. Customer control goes through `se-agent` commands, not by writing the trader's files here.
3. **Customer health is `readCustomerHealth`.** Do not add a second Mongo, Ollama, or gateway probe in this app.

## Verify

- Look at the rendered page (`yarn agent:trace`, then the loopback trace port).
- `yarn workspace @buydy/app-agent-web test` for the customer server.
- `yarn workspace @buydy/app-agent-cron test` when the refresh call or the trader files change.

<!-- ai-context:package-facts:start (generated, do not edit) -->
## Facts

- **Kind:** app (deployable), `apps/app-agent-web`. Test: `yarn workspace @buydy/app-agent-web test:unit`.
- **Depends on:** cl-status-pill, cl-table, iso-business-types, iso-opening-hours, se-agent, se-agent-profile, se-agent-update, se-ibkr.
- **Used by:** app-agent-cron. A change here also runs their tests in pre-push (2 workspaces in all).
- **Mongo collections named in src:** none.
- **Env vars read:** none.
- Static scan; whole graph in [WORKSPACE_MAP](../../docs/generated/WORKSPACE_MAP.md).
<!-- ai-context:package-facts:end -->
