# @buydy/se-agent-profile

What separates the agent's profiles (`sim`, `paper`, `live`) and how the agent may reach anything outside this Mac. Pure Node: no Mongo, no network, no logger. Used by `app-agent-cron`, `se-agent` and the heal and split scripts.

## Owns

- Profiles (`agentProfiles.js`): env file, broker mode, account kind, storage subdir, Mongo owner, launchd label, trace port. `assertAgentProfile` fails closed with `AgentProfileError` (`action: agentProfileRefused`, `reason`).
- Storage per profile and the copy-only split (`agentProfileRuntime.js`, `splitAgentStorage.js`).
- The agent home (`agentHome.js`): the repo from a checkout, `BUYDY_AGENT_HOME` when installed. The only place that computes a root.
- Trading settings and risk brakes per profile (`agentTradingSettings.js`), pinned over env files.
- Access policy (`agentAccessPolicy.js`): loopback endpoints, the ssh command line, scoped SSH and Mongo identities, the agent's owned and read-only collections.

## Rules

1. **Never change a value here as a side effect.** Caps, broker modes, account kinds and collections are real-money controls. A value change is its own commit, asked for by the owner.
2. **Fail closed.** A missing or contradictory input throws `AgentProfileError`; it never falls back to another profile.
3. **No I/O beyond reading the filesystem.** No Mongo, HTTP or child processes, so every consumer can call it at boot.
4. Full rule: `.cursor/rules/local-agent-trader-control.mdc` §0a and §0b.

## Verify

- `yarn workspace @buydy/se-agent-profile test`, then `yarn workspace @buydy/app-agent-cron test`.

<!-- ai-context:package-facts:start (generated, do not edit) -->
## Facts

- **Kind:** server package, `packages/server/se-agent-profile`. Test: `yarn workspace @buydy/se-agent-profile test:unit`.
- **Depends on:** se-ibkr.
- **Used by:** app-agent-cron, app-agent-web, se-agent, se-agent-owner, se-agent-update. A change here also runs their tests in pre-push (7 workspaces in all).
- **Mongo collections named in src:** none.
- **Env vars read:** none.
- Static scan; whole graph in [WORKSPACE_MAP](../../../docs/generated/WORKSPACE_MAP.md).
<!-- ai-context:package-facts:end -->
