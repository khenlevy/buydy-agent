import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildOllamaLaunchAgentPlist,
  buildTraderLaunchAgentPlist,
} from "../../src/deploy/releaseLocalMac.js";
import { resolveReleaseProfile } from "../../src/deploy/releaseProfile.js";
import { evaluateLiveTradingGate } from "@buydy/se-agent";
import { agentTradingSettings } from "@buydy/se-agent-profile";

const envKeys = (xml) => [...xml.matchAll(/^ {4}<key>([^<]+)<\/key>/gm)].map((m) => m[1]);

test("trader plist: fixed loopback env first, forwarded keys after in forward-list order, no duplicates", () => {
  const xml = buildTraderLaunchAgentPlist({
    nodeBinPath: "/n",
    logDir: "/l",
    allowOrderPlacement: true,
    nodeEnv: "dev",
    forwardedEnv: {
      AGENT_PLAYBOOK_ID: "p",
      STOCKS_AGENT_SERVICE_TOKEN: "a&b<c>",
      NODE_ENV: "ignored",
      AGENT_LLM_MODEL: "",
    },
  });
  const keys = envKeys(xml);
  assert.deepEqual(keys.slice(0, 2), ["NODE_ENV", "OLLAMA_HOST"]);
  assert.deepEqual(keys.slice(-2), ["STOCKS_AGENT_SERVICE_TOKEN", "AGENT_PLAYBOOK_ID"]);
  assert.equal(keys.filter((k) => k === "NODE_ENV").length, 1);
  assert.ok(xml.includes("<string>a&amp;b&lt;c&gt;</string>"));
  assert.ok(xml.includes("<key>AGENT_ALLOW_ORDER_PLACEMENT</key>\n    <string>true</string>"));
  assert.ok(xml.includes("<key>NODE_ENV</key>\n    <string>development</string>"));
  assert.ok(xml.includes("<key>AGENT_BROKER_MODE</key>\n    <string>paper-local</string>"));
  assert.ok(xml.includes("<key>WorkingDirectory</key>"));
});

test("trader plist: only the string 'true' arms orders; other NODE_ENV values become production", () => {
  for (const allowOrderPlacement of ["TRUE", "1", false, undefined]) {
    const xml = buildTraderLaunchAgentPlist({
      nodeBinPath: "/n",
      logDir: "/l",
      allowOrderPlacement,
    });
    assert.ok(xml.includes("<key>AGENT_ALLOW_ORDER_PLACEMENT</key>\n    <string>false</string>"));
    assert.ok(xml.includes("<key>NODE_ENV</key>\n    <string>production</string>"));
  }
});

test("ollama plist: loopback serve, no WorkingDirectory, logs under logDir", () => {
  const xml = buildOllamaLaunchAgentPlist({ ollamaBinPath: "/o", logDir: "/l" });
  assert.deepEqual(envKeys(xml), ["OLLAMA_HOST", "OLLAMA_ORIGINS"]);
  assert.ok(xml.includes("<string>/o</string>\n    <string>serve</string>"));
  assert.ok(!xml.includes("WorkingDirectory"));
  assert.ok(xml.includes("<string>/l/ollama.stderr.log</string>"));
});

test("a release is production unless --dev; agent:start needs an explicit NODE_ENV", () => {
  const prod = { nodeEnv: "production", agentEnvProfile: "production", agentProfile: "live" };
  const dev = { nodeEnv: "development", agentEnvProfile: "dev", agentProfile: "paper" };
  // Full `yarn release` and `yarn release:agent`: production, even from a dev shell.
  assert.deepEqual(resolveReleaseProfile(new Set(["--skip-model-pull"]), {}), prod);
  assert.deepEqual(resolveReleaseProfile(new Set([]), { NODE_ENV: "development" }), prod);
  assert.deepEqual(resolveReleaseProfile(new Set([]), { AGENT_ENV_PROFILE: "dev" }), prod);
  assert.deepEqual(resolveReleaseProfile(new Set(["--dev"]), {}), dev);
  // `yarn agent:start:dev` / `:prod`
  assert.deepEqual(
    resolveReleaseProfile(new Set(["--start-timers"]), { NODE_ENV: "production" }),
    prod
  );
  assert.deepEqual(
    resolveReleaseProfile(new Set(["--start-timers"]), { NODE_ENV: "development" }),
    dev
  );
  assert.ok(resolveReleaseProfile(new Set(["--start-timers"]), {}).error);
});

test("no release command crosses between dev and live profiles", () => {
  const start = new Set(["--start-timers"]);
  assert.ok(resolveReleaseProfile(start, { NODE_ENV: "development", AGENT_PROFILE: "live" }).error);
  assert.ok(resolveReleaseProfile(start, { NODE_ENV: "production", AGENT_PROFILE: "paper" }).error);
  assert.ok(resolveReleaseProfile(new Set([]), { AGENT_PROFILE: "sim" }).error);
  assert.ok(resolveReleaseProfile(new Set(["--dev"]), { AGENT_PROFILE: "live" }).error);
  assert.equal(
    resolveReleaseProfile(start, { NODE_ENV: "development", AGENT_PROFILE: "sim" }).agentProfile,
    "sim"
  );
});

test("a production start on today's .env.production places no real orders", () => {
  const gate = evaluateLiveTradingGate({
    AGENT_BROKER_MODE: "paper-local",
    AGENT_ALLOW_ORDER_PLACEMENT: "false",
    IBKR_TRADING_MODE: "live",
    IBKR_ACCOUNT_ID: "U00000000",
    ...agentTradingSettings(null),
  });
  assert.equal(gate.realMoney, false);
  assert.equal(gate.ordersRequested, false);
  assert.equal(gate.armed, false);
  assert.deepEqual(gate.reasons, []);
  // Only the two go-live lines arm it, and only with every brake from the code settings.
  const live = evaluateLiveTradingGate({
    AGENT_BROKER_MODE: "ibkr-live",
    AGENT_ALLOW_ORDER_PLACEMENT: "true",
    IBKR_TRADING_MODE: "live",
    IBKR_ACCOUNT_ID: "U00000000",
    ...agentTradingSettings(null),
  });
  assert.equal(live.armed, true);
});
