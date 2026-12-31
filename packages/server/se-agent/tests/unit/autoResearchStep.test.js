import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  closedCaseThisRound,
  leanLoopEnabled,
  planAutoStep,
  resetCaseTranscript,
  storedBarQualify,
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

describe("storedBarQualify", () => {
  const at = new Date().toISOString();
  const reading = (value) => ({ value, observedAt: at });
  const clears = {
    dcf: { value: 2.06, quality: "HIGH", observedAt: at },
    CashROECurrent: reading(0.14),
    CfoToNetIncomeCurrent: reading(1.9),
    FreeCashFlowConversionCurrent: reading(1.2),
    CFO_to_Net_Income_Current: reading(1.9),
    cashQuality: { quality: "HIGH", cashRoe: 0.14, cfoToNetIncome: 1.9, fcfConversion: 1.2 },
    filingNumbers: { status: "UNREADABLE", headlines: [], riskFlags: [] },
  };
  const machine = (findings, extra = {}) => ({
    symbol: "600309.SHG",
    step: "close",
    findings,
    ...extra,
  });

  it("qualifies a name that clears every stored check when no filing came back", () => {
    const step = planAutoStep(run(), machine(clears));
    assert.equal(step?.reason, "stored_bar_clear");
    assert.equal(step.input.outcome, "QUALIFIED");
    assert.match(step.input.reason, /^600309\.SHG clears the buy bar/);
  });

  it("leaves any filing with something to judge to the model", () => {
    for (const filingNumbers of [
      undefined,
      { status: "OBSERVED" },
      { status: "UNREADABLE", headlines: ["Notice of default"] },
      { status: "UNREADABLE", riskFlags: ["parse_failed"] },
      { status: "UNREADABLE", latestPublishedAt: at },
    ]) {
      assert.equal(storedBarQualify(run(), machine({ ...clears, filingNumbers })), null);
    }
  });

  it("never qualifies a failed bar, an unread news shock, an early step, or a readiness pass", () => {
    const lowUpside = { ...clears, dcf: { ...clears.dcf, value: 0.1 } };
    assert.equal(storedBarQualify(run(), machine(lowUpside)), null);
    const lowCash = { ...clears, cashQuality: { ...clears.cashQuality, quality: "LOW" } };
    assert.equal(storedBarQualify(run(), machine(lowCash)), null);
    const shock = { ...clears, postSnapshotDisclosures: { count: 1 } };
    assert.equal(storedBarQualify(run(), machine(shock)), null);
    assert.equal(storedBarQualify(run(), machine(clears, { step: "peer" })), null);
    assert.equal(
      storedBarQualify(run({ pass: { readinessSymbol: "600309.SHG" } }), machine(clears)),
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
