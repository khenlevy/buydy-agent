import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  deriveReadinessBrokerTool,
  trackCallToolStall,
} from "../../src/decisions/readinessCallTool.js";
import { runAgentLoop } from "../../src/runAgentLoop.js";

const CALL_TOOL_JSON =
  '{"gate_verification":"readiness broker checks","filing_and_debt_risk":"none","duel_verdict":"single name","action":"CALL_TOOL"}';

describe("readinessCallTool", () => {
  it("derives the broker sequence from researchSeen", () => {
    const seen = new Set();
    assert.deepEqual(deriveReadinessBrokerTool("1099.HK", seen), {
      tool: "get_broker_account_and_positions",
      input: {},
    });
    seen.add("get_broker_account_and_positions");
    assert.deepEqual(deriveReadinessBrokerTool("1099.HK", seen), {
      tool: "get_exchange_session",
      input: { symbols: ["1099.HK"] },
    });
    seen.add("get_exchange_session");
    assert.deepEqual(deriveReadinessBrokerTool("1099.HK", seen), {
      tool: "assess_trade_decision",
      input: { buydySymbol: "1099.HK", side: "BUY" },
    });
    seen.add("assess_trade_decision");
    assert.equal(deriveReadinessBrokerTool("1099.HK", seen), null);
  });

  it("breaks after five identical CALL_TOOL emits with no receipt", () => {
    let stall = { count: 0, fingerprint: "" };
    for (let i = 0; i < 4; i += 1) {
      stall = trackCallToolStall(stall, CALL_TOOL_JSON, false);
      assert.equal(stall.shouldBreak, false);
    }
    stall = trackCallToolStall(stall, CALL_TOOL_JSON, false);
    assert.equal(stall.shouldBreak, true);
    assert.equal(stall.count, 5);
    stall = trackCallToolStall(stall, CALL_TOOL_JSON, true);
    assert.equal(stall.count, 0);
  });
});

describe("runAgentLoop readiness CALL_TOOL injection", () => {
  it("injects derived broker tool when machine.tool is null", async () => {
    let brokerCalls = 0;
    const result = await runAgentLoop({
      userMessage: "READINESS 1099.HK",
      traderMachine: true,
      readinessSymbol: "1099.HK",
      maxIterations: 3,
      untilStop: false,
      principal: { sub: "local-owner", role: "system-scheduler" },
      env: { AGENT_LLM_THINK: "false", OPENAI_API_KEY: "test-key" },
      tools: [
        {
          name: "get_broker_account_and_positions",
          description: "Account",
          input_schema: { type: "object", properties: {} },
          execute: async () => {
            brokerCalls += 1;
            return { equityUsd: 100_000, positions: [] };
          },
        },
        {
          name: "get_exchange_session",
          description: "Session",
          input_schema: {
            type: "object",
            properties: { symbols: { type: "array", items: { type: "string" } } },
          },
          execute: async () => ({ sessions: [] }),
        },
      ],
      completeMessages: async () => ({
        stopReason: "stop",
        text: CALL_TOOL_JSON,
        content: [{ type: "text", text: CALL_TOOL_JSON }],
        toolUseBlocks: [],
        usage: { inputTokens: 1, outputTokens: 1 },
        truncated: false,
      }),
    });
    assert.equal(brokerCalls, 1);
    assert.ok(
      (result.toolCalls || []).some((row) => row.name === "get_broker_account_and_positions")
    );
  });

  it("stops the pass after five stalled CALL_TOOL replies", async () => {
    const buyAudits = [];
    const result = await runAgentLoop({
      userMessage: "No readiness mask",
      traderMachine: true,
      readinessSymbol: "1099.HK",
      maxIterations: 12,
      untilStop: false,
      principal: { sub: "local-owner", role: "system-scheduler" },
      env: { AGENT_LLM_THINK: "false", OPENAI_API_KEY: "test-key" },
      tools: [],
      onOpenMarketBuy: async (row) => {
        buyAudits.push(row);
      },
      completeMessages: async () => ({
        stopReason: "stop",
        text: CALL_TOOL_JSON,
        content: [{ type: "text", text: CALL_TOOL_JSON }],
        toolUseBlocks: [],
        usage: { inputTokens: 1, outputTokens: 1 },
        truncated: false,
      }),
    });
    assert.equal(result.stopReason, "call_tool_mask_stall");
    const audit = buyAudits.find((row) => row.reason === "call_tool_mask_stall");
    assert.ok(audit);
    assert.equal(audit.callToolStallCount, 5);
    assert.equal(audit.readinessSymbol, "1099.HK");
    assert.equal(audit.missingReadinessMask, true);
  });
});