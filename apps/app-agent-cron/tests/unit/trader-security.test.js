import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildOllamaLaunchAgentPlist,
  buildTraderLaunchAgentPlist,
  parseAgentScheduleIntervalMs,
  resolvePlaybookPrompt,
  verifyZeroInboundPosture,
} from "../../src/index.js";

describe("@buydy/app-agent-cron security posture, launchd release plists, and playbooks", () => {
  it("verifies zero-inbound loopback posture and blocks 0.0.0.0 OLLAMA_HOST", () => {
    const ok = verifyZeroInboundPosture({
      AGENT_LLM_PROVIDER: "ollama",
      OLLAMA_BASE_URL: "http://127.0.0.1:11434",
      AGENT_BROKER_MODE: "ibkr-paper",
      IBKR_GATEWAY_URL: "https://127.0.0.1:5000",
    });
    assert.equal(ok.inboundListeningPorts, 0);
    assert.equal(ok.allowOrderPlacement, false);

    assert.throws(
      () =>
        verifyZeroInboundPosture({
          OLLAMA_HOST: "0.0.0.0:11434",
        }),
      /OLLAMA_LAN_EXPOSURE_BLOCKED/
    );
  });

  it("generates locked-down macOS launchd plists with 127.0.0.1 loopback and strict-local privacy", () => {
    const ollamaPlist = buildOllamaLaunchAgentPlist({
      ollamaBinPath: "/opt/homebrew/bin/ollama",
      logDir: "/tmp/buydy-agent-logs",
    });
    assert.ok(ollamaPlist.includes("<string>127.0.0.1:11434</string>"));
    assert.ok(!ollamaPlist.includes("0.0.0.0"));

    const traderPlist = buildTraderLaunchAgentPlist({
      nodeBinPath: "/opt/homebrew/bin/node",
      logDir: "/tmp/buydy-agent-logs",
      model: "qwen3.5:9b",
    });
    assert.ok(traderPlist.includes("<string>strict-local</string>"));
    assert.ok(traderPlist.includes("<string>http://127.0.0.1:11434</string>"));
    assert.ok(traderPlist.includes("<string>qwen3.5:9b</string>"));
  });

  it("parses schedule intervals with a 1-minute safety floor", () => {
    assert.equal(parseAgentScheduleIntervalMs({}), 4 * 60 * 60 * 1000);
    assert.equal(
      parseAgentScheduleIntervalMs({ AGENT_SCHEDULE_INTERVAL_MINUTES: "30" }),
      30 * 60 * 1000
    );
    assert.equal(
      parseAgentScheduleIntervalMs({ AGENT_SCHEDULE_INTERVAL_MS: "500" }),
      4 * 60 * 60 * 1000
    );
  });

  it("resolves built-in and custom trading playbooks", () => {
    const loop = resolvePlaybookPrompt("continuous-paper-loop");
    assert.equal(loop.playbookId, "continuous-paper-loop");
    assert.ok(loop.prompt.includes("get_broker_account_and_positions"));
    assert.ok(loop.prompt.includes("ask_buydy_interface"));
    assert.ok(!loop.prompt.includes("{{POLICY_VIEW_ID}}"));

    const daily = resolvePlaybookPrompt("daily-opportunity-scan");
    assert.equal(daily.playbookId, "daily-opportunity-scan");
    assert.ok(daily.prompt.includes("screen_stocks_heatmap"));

    const custom = resolvePlaybookPrompt("daily-opportunity-scan", "Check TEL.OL only");
    assert.equal(custom.playbookId, "custom");
    assert.equal(custom.prompt, "Check TEL.OL only");
  });
});
