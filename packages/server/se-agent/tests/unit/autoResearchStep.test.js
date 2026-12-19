import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  closedCaseThisRound,
  leanLoopEnabled,
  planAutoStep,
  resetCaseTranscript,
  storedBarReject,
} from "../../src/agentLoop/autoResearchStep.js";

const run = (extra = {}) => ({
  opts: { traderMachine: true },
  env: {},
  pass: { delivered: new Set() },
  messages: [{ role: "user", content: "head" }],
  headLength: 1,
  ...extra,
});

const lowDcf = {
  profile: { sector: "Energy" },
  dcf: { value: 0.1, quality: "HIGH", observedAt: new Date().toISOString() },
};

describe("lean loop switch", () => {
  it("is on unless AGENT_LEAN_LOOP is false", () => {
    assert.equal(leanLoopEnabled({}), true);
    assert.equal(leanLoopEnabled({ AGENT_LEAN_LOOP: "FALSE" }), false);
    assert.equal(planAutoStep(run({ env: { AGENT_LEAN_LOOP: "false" } }), { tool: "x" }), null);
  });

  it("never runs outside the trader machine", () => {
    assert.equal(planAutoStep(run({ opts: {} }), { step: "filings", tool: "x" }), null);
  });
});

describe("planAutoStep", () => {
  it("runs the step's tool and hands a repeat of the same call back to the model", () => {
    const r = run();
    const machine = {
      symbol: "EQNR.OL",
      step: "filings",
      tool: "get_company_disclosures",
      input: { symbol: "EQNR.OL" },
      findings: {},
    };
    assert.deepEqual(planAutoStep(r, machine), {
      tool: "get_company_disclosures",
      input: { symbol: "EQNR.OL" },
      reason: "step_tool",
    });
    assert.equal(planAutoStep(r, machine), null);
  });

  it("leaves a close step with no stored failure to the model", () => {
    const machine = {
      symbol: "EQNR.OL",
      step: "close",
      tool: null,
      findings: {},
    };
    assert.equal(planAutoStep(run(), machine), null);
  });
});

describe("storedBarReject", () => {
  it("rejects a stored DCF upside under the bar once the deep dive ran", () => {
    const step = storedBarReject(run(), {
      symbol: "EQNR.OL",
      step: "peer",
      findings: lowDcf,
    });
    assert.equal(step.input.outcome, "REJECTED");
    assert.match(step.input.reason, /^EQNR\.OL fails the buy bar on stored readings: /);
  });

  it("waits for the deep dive, skips readiness passes, and leaves missing readings to the model", () => {
    assert.equal(
      storedBarReject(run(), {
        symbol: "EQNR.OL",
        step: "deep_dive",
        findings: lowDcf,
      }),
      null
    );
    assert.equal(
      storedBarReject(run({ pass: { readinessSymbol: "EQNR.OL" } }), {
        symbol: "EQNR.OL",
        step: "close",
        findings: lowDcf,
      }),
      null
    );
    assert.equal(
      storedBarReject(run(), {
        symbol: "EQNR.OL",
        step: "close",
        findings: {},
      }),
      null
    );
  });
});

describe("case transcript reset", () => {
  it("drops everything after the first prompt once a case closes", () => {
    const r = run({
      messages: [
        { role: "user", content: "head" },
        { role: "assistant", content: [] },
        { role: "user", content: [] },
      ],
      lastAutoFingerprint: "x",
    });
    assert.equal(resetCaseTranscript(r), true);
    assert.deepEqual(r.messages, [{ role: "user", content: "head" }]);
    assert.equal(r.lastAutoFingerprint, null);
    assert.equal(resetCaseTranscript(run({ env: { AGENT_LEAN_LOOP: "false" } })), false);
  });

  it("counts only a successful close", () => {
    assert.equal(closedCaseThisRound([{ trace: { name: "close_research_case", ok: true } }]), true);
    assert.equal(
      closedCaseThisRound([{ trace: { name: "close_research_case", ok: false } }]),
      false
    );
  });
});
