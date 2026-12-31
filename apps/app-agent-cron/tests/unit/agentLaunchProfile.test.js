import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { LOCAL_OWNER_USER_ID } from "@buydy/se-agent";
import {
  ALL_TRADER_LAUNCHD_LABELS,
  bootAgentProfile,
  conflictingTraderLabels,
  resolveLaunchProfile,
  traderLaunchdLabel,
} from "../../src/security/agentLaunchProfile.js";
import { hydrateAgentConfigEnv } from "../../src/security/ensureAgentSshTunnel.js";

function tmpRepo({ liveDir = false } = {}) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "agent-launch-"));
  fs.mkdirSync(path.join(repo, "logs", "agent-trader", liveDir ? "live" : ""), { recursive: true });
  return repo;
}

test("no AGENT_PROFILE keeps the pre-profile layout (the running live agent is unchanged)", () => {
  const launch = resolveLaunchProfile({}, tmpRepo());
  assert.equal(launch.profile, null);
  assert.deepEqual(launch.runtimeEnv, {});
  assert.equal(traderLaunchdLabel({}, tmpRepo()), "co.buydy.agent-scheduler-trader");
});

test("live stays on the legacy layout until its storage was split", () => {
  assert.equal(resolveLaunchProfile({ AGENT_PROFILE: "live" }, tmpRepo()).profile, null);
  const repo = tmpRepo({ liveDir: true });
  const launch = resolveLaunchProfile({ AGENT_PROFILE: "live" }, repo);
  assert.equal(launch.profile.name, "live");
  assert.equal(
    launch.runtimeEnv.AGENT_AUDIT_LOG_DIR,
    path.join(repo, "logs", "agent-trader", "live")
  );
});

test("paper and sim always get their own storage and label", () => {
  const repo = tmpRepo();
  const paper = resolveLaunchProfile({ AGENT_PROFILE: "paper" }, repo);
  const sim = resolveLaunchProfile({ AGENT_PROFILE: "sim" }, repo);
  assert.notEqual(paper.runtimeEnv.AGENT_AUDIT_LOG_DIR, sim.runtimeEnv.AGENT_AUDIT_LOG_DIR);
  assert.equal(
    traderLaunchdLabel({ AGENT_PROFILE: "paper" }, repo),
    "co.buydy.agent-scheduler-trader.paper"
  );
  assert.equal(new Set(ALL_TRADER_LAUNCHD_LABELS).size, 3);
});

test("paper and live never run together (one IBKR gateway); sim may run beside either", () => {
  assert.deepEqual(conflictingTraderLabels("co.buydy.agent-scheduler-trader.paper"), [
    "co.buydy.agent-scheduler-trader",
  ]);
  assert.deepEqual(conflictingTraderLabels("co.buydy.agent-scheduler-trader"), [
    "co.buydy.agent-scheduler-trader.paper",
  ]);
  assert.deepEqual(conflictingTraderLabels("co.buydy.agent-scheduler-trader.sim"), []);
});

test("an unknown profile name refuses instead of falling back", () => {
  assert.throws(
    () => resolveLaunchProfile({ AGENT_PROFILE: "prod" }, tmpRepo()),
    (err) => err.reason === "agent_profile_unknown"
  );
});

test("boot refuses a paper profile on a live account and scopes Mongo rows per profile", () => {
  const repo = tmpRepo();
  assert.throws(
    () =>
      bootAgentProfile(
        {
          AGENT_PROFILE: "paper",
          AGENT_BROKER_MODE: "ibkr-paper",
          IBKR_TRADING_MODE: "paper",
          IBKR_ACCOUNT_ID: "U1",
        },
        repo
      ),
    (err) => err.action === "agentProfileRefused" && err.reason === "paper_profile_live_account"
  );
  const profile = bootAgentProfile(
    { AGENT_PROFILE: "sim", AGENT_BROKER_MODE: "paper-local" },
    repo
  );
  assert.equal(profile.name, "sim");
  assert.equal(LOCAL_OWNER_USER_ID, "local-owner:sim");
  assert.ok(fs.existsSync(path.join(repo, "logs", "agent-trader", "sim")));
});

test("a dev profile never takes broker keys from .env.production", () => {
  const env = hydrateAgentConfigEnv({ AGENT_PROFILE: "sim" });
  assert.equal(env.AGENT_BROKER_MODE, "paper-local");
  assert.equal(env.AGENT_ENV_PROFILE, "dev");
  assert.ok(env.AGENT_AUDIT_LOG_DIR.endsWith(path.join("logs", "agent-trader", "sim")));
  const paper = hydrateAgentConfigEnv({ AGENT_PROFILE: "paper" });
  assert.notEqual(paper.AGENT_BROKER_MODE, "ibkr-live");
  assert.notEqual(paper.IBKR_TRADING_MODE, "live");
});

test("legacy layout pins the IBKR state dirs to the storage dir, not the code folder", async () => {
  const { bootAgentProfile } = await import("../../src/security/agentLaunchProfile.js");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-legacy-"));
  const env = { AGENT_PROFILE: "live" };
  assert.equal(bootAgentProfile(env, home), null);
  assert.equal(env.AGENT_AUDIT_LOG_DIR, path.join(home, "logs", "agent-trader"));
  assert.equal(env.IBKR_SELF_HEAL_LOG_DIR, path.join(home, "logs", "agent-trader"));
  const set = { AGENT_PROFILE: "live", IBKR_SELF_HEAL_LOG_DIR: "/kept" };
  bootAgentProfile(set, home);
  assert.equal(set.IBKR_SELF_HEAL_LOG_DIR, "/kept");
});
