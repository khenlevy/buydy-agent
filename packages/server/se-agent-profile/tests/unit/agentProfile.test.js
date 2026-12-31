import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  AGENT_PROFILES,
  AGENT_PROFILE_NAMES,
  AgentProfileError,
  agentProfileConflicts,
  agentProfileRuntimeEnv,
  agentStorageDir,
  applyAgentStorageSplit,
  assertAgentProfile,
  assertAgentStorageReady,
  planAgentStorageSplit,
  resolveAgentProfile,
  resolveReadStorage,
} from "../../src/index.js";

const LIVE_ENV = {
  AGENT_PROFILE: "live",
  AGENT_BROKER_MODE: "ibkr-live",
  IBKR_TRADING_MODE: "live",
  IBKR_ACCOUNT_ID: "U1234567",
};
const PAPER_ENV = {
  AGENT_PROFILE: "paper",
  AGENT_BROKER_MODE: "ibkr-paper",
  IBKR_TRADING_MODE: "paper",
  IBKR_ACCOUNT_ID: "DU7654321",
};

const refusal = (fn, reason) =>
  assert.throws(fn, (err) => err instanceof AgentProfileError && err.reason === reason);

test("no profile, no default: unset and unknown names refuse", () => {
  refusal(() => resolveAgentProfile({}), "agent_profile_unset");
  refusal(() => resolveAgentProfile({ AGENT_PROFILE: "prod" }), "agent_profile_unknown");
  assert.equal(resolveAgentProfile({ AGENT_PROFILE: " LIVE " }).name, "live");
});

test("profiles never share storage, Mongo owner scope, launchd label, trace port or env file stage", () => {
  const repo = "/repo";
  for (const field of ["storageSubdir", "ownerUserId", "launchdLabel", "tracePort", "brokerMode"]) {
    const values = AGENT_PROFILE_NAMES.map((n) => AGENT_PROFILES[n][field]);
    assert.equal(new Set(values).size, values.length, `${field} must differ per profile`);
  }
  const dirs = AGENT_PROFILE_NAMES.map((n) => agentStorageDir(AGENT_PROFILES[n], repo));
  assert.equal(new Set(dirs).size, dirs.length);
  assert.equal(AGENT_PROFILES.live.envFile, ".env.production");
  for (const n of ["sim", "paper"]) assert.equal(AGENT_PROFILES[n].envFile, ".env.dev");
});

test("live keeps the ids the running live agent already uses (no Mongo migration)", () => {
  assert.equal(AGENT_PROFILES.live.ownerUserId, "local-owner");
  assert.equal(AGENT_PROFILES.live.launchdLabel, "co.buydy.agent-scheduler-trader");
});

test("coherent live and paper envs pass", () => {
  assert.equal(assertAgentProfile(LIVE_ENV).name, "live");
  assert.equal(assertAgentProfile(PAPER_ENV).name, "paper");
});

test("live profile refuses a paper account, paper profile refuses a live account", () => {
  refusal(
    () => assertAgentProfile({ ...LIVE_ENV, IBKR_ACCOUNT_ID: "DU1" }),
    "live_profile_paper_account"
  );
  refusal(
    () => assertAgentProfile({ ...PAPER_ENV, IBKR_ACCOUNT_ID: "U1" }),
    "paper_profile_live_account"
  );
  refusal(() => assertAgentProfile({ ...LIVE_ENV, IBKR_ACCOUNT_ID: "" }), "ibkr_account_missing");
});

test("a dev profile cannot be started with a live broker mode or trading mode", () => {
  refusal(
    () => assertAgentProfile({ ...PAPER_ENV, AGENT_BROKER_MODE: "ibkr-live" }),
    "broker_mode_mismatch"
  );
  refusal(
    () => assertAgentProfile({ ...PAPER_ENV, IBKR_TRADING_MODE: "live" }),
    "ibkr_trading_mode_mismatch"
  );
  refusal(
    () => assertAgentProfile({ ...LIVE_ENV, AGENT_ENV_PROFILE: "dev" }),
    "env_profile_mismatch"
  );
  refusal(
    () => assertAgentProfile({ AGENT_PROFILE: "sim", AGENT_BROKER_MODE: "ibkr-paper" }),
    "broker_mode_mismatch"
  );
});

test("all conflicts are reported, not only the first", () => {
  const conflicts = agentProfileConflicts(AGENT_PROFILES.live, {
    ...LIVE_ENV,
    AGENT_BROKER_MODE: "ibkr-paper",
    IBKR_ACCOUNT_ID: "DU1",
  });
  assert.deepEqual(
    conflicts.map((c) => c.reason),
    ["broker_mode_mismatch", "live_profile_paper_account"]
  );
});

test("runtime env points every derived key at the profile's own storage and scope", () => {
  const env = agentProfileRuntimeEnv(AGENT_PROFILES.paper, "/repo");
  assert.equal(env.AGENT_AUDIT_LOG_DIR, path.join("/repo", "logs", "agent-trader", "paper"));
  assert.equal(env.IBKR_SELF_HEAL_LOG_DIR, env.AGENT_AUDIT_LOG_DIR);
  assert.equal(
    env.AGENT_PAPER_LEDGER_FILE,
    path.join(env.AGENT_AUDIT_LOG_DIR, "paper-ledger.json")
  );
  assert.equal(env.AGENT_ENV_PROFILE, "dev");
  assert.equal(
    agentProfileRuntimeEnv(AGENT_PROFILES.live, "/repo").AGENT_ENV_PROFILE,
    "production"
  );
});

function tmpRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "agent-profile-"));
  const legacy = path.join(repo, "logs", "agent-trader");
  fs.mkdirSync(legacy, { recursive: true });
  const write = (name, value) =>
    fs.writeFileSync(
      path.join(legacy, name),
      typeof value === "string" ? value : JSON.stringify(value)
    );
  return { repo, legacy, write };
}

test("live start refuses while the legacy dir still holds its book", () => {
  const { repo, write } = tmpRepo();
  write("book.json", { source: { brokerMode: "ibkr-live", accountId: "U1234567" } });
  refusal(
    () => assertAgentStorageReady(AGENT_PROFILES.live, repo, "U1234567"),
    "agent_storage_not_split"
  );
  // A paper profile is not blocked by the live book.
  assert.ok(assertAgentStorageReady(AGENT_PROFILES.paper, repo, "DU1"));
});

test("split copies the live account's state and leaves paper-era rows behind", () => {
  const { repo, legacy, write } = tmpRepo();
  const since = "2026-12-10T05:11:00.000Z";
  write("book.json", { source: { brokerMode: "ibkr-live", accountId: "U1234567" } });
  write("transactions.json", [
    { at: "2026-12-08T03:00:00.000Z", symbol: "2343.HK" },
    { at: "2026-12-10T06:00:00.000Z", symbol: "TFG.JSE" },
    { at: "2026-12-09T06:00:00.000Z", symbol: "X", accountId: "U1234567" },
    { at: "2026-12-10T07:00:00.000Z", symbol: "Y", accountId: "DU7654321" },
  ]);
  write("sale-cooldowns.json", {
    entries: {
      "2343.HK": { soldAt: "2026-12-08T03:00:13.468Z" },
      "ALD.AU": { soldAt: "2026-12-10T06:00:00.000Z" },
    },
  });
  write("paper-ledger.json", [{ buydySymbol: "ALK.AU" }]);
  write("ollama.stdout.log", "x");
  write("agent-trader-2026-12-09.log", "old");
  write("agent-trader-2026-12-10.log", "new");
  write("picks.json", { picks: [] });

  const plan = planAgentStorageSplit({
    profile: AGENT_PROFILES.live,
    repoRoot: repo,
    accountId: "U1234567",
    since,
  });
  const by = Object.fromEntries(plan.items.map((i) => [i.name, i]));
  assert.equal(by["paper-ledger.json"].action, "skip");
  assert.equal(by["ollama.stdout.log"].action, "skip");
  assert.equal(by["agent-trader-2026-12-09.log"].action, "skip");
  assert.equal(by["agent-trader-2026-12-10.log"].action, "copy");
  assert.equal(by["transactions.json"].kept, 2);
  assert.equal(by["transactions.json"].dropped, 2);
  assert.equal(by["sale-cooldowns.json"].kept, 1);

  const result = applyAgentStorageSplit(plan);
  const live = path.join(legacy, "live");
  assert.equal(result.to, live);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(live, "transactions.json"), "utf8")).map((r) => r.symbol),
    ["TFG.JSE", "X"]
  );
  assert.ok(!fs.existsSync(path.join(live, "paper-ledger.json")));
  // Copy only: the legacy files are untouched, and the split never runs twice.
  assert.ok(fs.existsSync(path.join(legacy, "paper-ledger.json")));
  refusal(() => applyAgentStorageSplit(plan), "split_target_not_empty");
  assert.ok(assertAgentStorageReady(AGENT_PROFILES.live, repo, "U1234567"));
});

test("readers open live once split, the legacy root before, and a named profile's dir", () => {
  const { repo, legacy } = tmpRepo();
  assert.deepEqual(resolveReadStorage(repo), { profile: null, dir: legacy, legacy: true });
  assert.equal(resolveReadStorage(repo, "paper").dir, path.join(legacy, "paper"));
  fs.mkdirSync(path.join(legacy, "live"));
  const live = resolveReadStorage(repo);
  assert.equal(live.profile.name, "live");
  assert.equal(live.dir, path.join(legacy, "live"));
  refusal(() => resolveReadStorage(repo, "prod"), "agent_profile_unknown");
});

test("split needs a cutover time", () => {
  const { repo } = tmpRepo();
  refusal(
    () =>
      planAgentStorageSplit({
        profile: AGENT_PROFILES.live,
        repoRoot: repo,
        accountId: "U1",
        since: "",
      }),
    "split_since_required"
  );
});

test("agent home is the repo from source and BUYDY_AGENT_HOME when set", async () => {
  const { agentHome, agentEnvFilePath, runningFromSource } = await import("../../src/index.js");
  assert.equal(runningFromSource(), true);
  assert.ok(fs.existsSync(path.join(agentHome({}), "packages", "server", "se-agent-profile")));
  assert.equal(agentHome({ BUYDY_AGENT_HOME: "/opt/agent" }), "/opt/agent");
  assert.equal(
    agentEnvFilePath(".env.production", { BUYDY_AGENT_HOME: "/opt/agent" }),
    "/opt/agent/.env.production"
  );
});

test("trading settings keep today's values for every profile", async () => {
  const { AGENT_TRADING_SETTINGS, agentTradingSettings } = await import("../../src/index.js");
  for (const name of AGENT_PROFILE_NAMES) {
    assert.equal(AGENT_TRADING_SETTINGS[name].AGENT_RISK_MAX_NOTIONAL_USD, "150000");
    assert.equal(AGENT_TRADING_SETTINGS[name].AGENT_RISK_MAX_DAILY_LOSS_USD, "2000");
    assert.equal(AGENT_TRADING_SETTINGS[name].AGENT_RISK_MAX_OPEN_POSITIONS, "40");
    assert.equal(AGENT_TRADING_SETTINGS[name].AGENT_RISK_REQUIRE_STOP_LOSS, "true");
    assert.equal(AGENT_TRADING_SETTINGS[name].AGENT_SLATE_MIN_SHARED_ROUNDS, "12");
    assert.equal(AGENT_TRADING_SETTINGS[name].AGENT_STRATEGY_QUALITY_GATE, "shadow");
    assert.equal(AGENT_TRADING_SETTINGS[name].AGENT_STRATEGY_EARNINGS_BLOCK_DAYS, "5");
  }
  assert.equal(agentTradingSettings(null), AGENT_TRADING_SETTINGS.live);
  assert.equal(AGENT_TRADING_SETTINGS.live.AGENT_RISK_RESERVED_CASH_PCT, "1");
  assert.equal(AGENT_TRADING_SETTINGS.live.AGENT_RISK_MAX_DEPLOYED_PCT, "99");
  assert.equal(AGENT_TRADING_SETTINGS.paper.AGENT_RISK_RESERVED_CASH_PCT, "13.75");
});
