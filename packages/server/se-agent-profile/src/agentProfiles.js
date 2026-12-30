/**
 * The three agent profiles and everything each one fixes. Nothing here is read from env:
 * a profile name picks one frozen row, and every other value is derived from that row.
 *
 * - `sim`: simulated ledger (`paper-local`), no broker. Dev.
 * - `paper`: IBKR paper account (DU…/DF…). Dev.
 * - `live`: IBKR live account, real money. Prod.
 *
 * Two profiles never share a storage dir, a Mongo owner scope, a launchd label or a trace port
 * (pinned by tests). `live` keeps the ids the live agent already uses ("local-owner", the
 * original launchd label), so the live theses need no Mongo migration.
 */

export const AGENT_PROFILE_ENV_KEY = "AGENT_PROFILE";

/** Customer supervisor default. A profile already named by the launcher or .env is left alone. */
export function ensureCustomerProfile(env) {
  // A public install is production only: the live profile, real money, the user's IBKR live
  // account. Paper and sim stay owner tools on this Mac. The size scales with the account (see
  // customerSizing) and the user can set it smaller in their own `.env`.
  env[AGENT_PROFILE_ENV_KEY] = AGENT_PROFILES.live.name;
  return env;
}

/** The legacy two-way switch other code still reads; derived from the profile at boot. */
export const LEGACY_ENV_PROFILE = Object.freeze({ dev: "dev", production: "production" });

export const AGENT_PROFILES = Object.freeze({
  sim: Object.freeze({
    name: "sim",
    stage: "dev",
    envFile: ".env.dev",
    nodeEnv: "development",
    brokerMode: "paper-local",
    ibkrTradingMode: null,
    accountKind: "none",
    realMoney: false,
    storageSubdir: "sim",
    ownerUserId: "local-owner:sim",
    launchdLabel: "co.buydy.agent-scheduler-trader.sim",
    tracePort: 3929,
  }),
  paper: Object.freeze({
    name: "paper",
    stage: "dev",
    envFile: ".env.dev",
    nodeEnv: "development",
    brokerMode: "ibkr-paper",
    ibkrTradingMode: "paper",
    accountKind: "paper",
    realMoney: false,
    storageSubdir: "paper",
    ownerUserId: "local-owner:paper",
    launchdLabel: "co.buydy.agent-scheduler-trader.paper",
    tracePort: 3928,
  }),
  live: Object.freeze({
    name: "live",
    stage: "prod",
    envFile: ".env.production",
    nodeEnv: "production",
    brokerMode: "ibkr-live",
    ibkrTradingMode: "live",
    accountKind: "live",
    realMoney: true,
    storageSubdir: "live",
    ownerUserId: "local-owner",
    launchdLabel: "co.buydy.agent-scheduler-trader",
    tracePort: 3927,
  }),
});

export const AGENT_PROFILE_NAMES = Object.freeze(Object.keys(AGENT_PROFILES));

/** Repo-relative root of every profile's storage dir. Files directly in it are pre-profile (legacy). */
export const AGENT_STORAGE_ROOT = "logs/agent-trader";
