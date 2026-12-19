import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { briefingDeferralBlock } from "../../src/agentLoop/dispatchToolCalls.js";
import { failureKey } from "../../src/agentLoop/loopHelpers.js";
import {
  nonFilingText,
  validateDecision,
} from "../../src/agent/decisionValidator.js";
import { createMemoryResearchStore } from "../../src/research/researchStore.js";
import {
  closeOpenResearchCase,
  CODE_BRIEFING_DEFERRAL_REASON,
} from "../../src/research/controller/closeResearch.js";

const close = { name: "close_research_case" };
const sent = {
  type: "tool_use",
  id: "decision_9",
  name: "close_research_case",
  input: { outcome: "REJECTED", reason: "Cash weak.", symbol: "BCP.LS" },
};

describe("a close rejected again on its briefing is deferred by code (BCP.LS, 2026-12-09)", () => {
  it("rewrites the identical repeat of a BRIEFING_GAP close into a DEFERRED close", () => {
    const run = {
      failedThisPass: new Map([
        [
          failureKey(sent.name, sent.input),
          "BRIEFING_GAP: Include every exact Gap phrase",
        ],
      ]),
    };
    const block = briefingDeferralBlock(run, close, sent, sent.input);
    assert.equal(block.id, "decision_9");
    assert.equal(block.input.outcome, "DEFERRED");
    assert.equal(block.input.symbol, "BCP.LS");
    assert.match(block.input.reason, /briefing_gap_unresolved/);
  });

  it("defers a reworded second close for the same case (BCP.LS reworded it 5 times)", () => {
    const run = {
      failedThisPass: new Map([
        [
          failureKey(sent.name, sent.input),
          "BRIEFING_GAP: Include every exact Gap phrase",
        ],
      ]),
    };
    const reworded = {
      ...sent,
      input: { ...sent.input, reason: "Cash weak; DCF upside gap." },
    };
    assert.equal(
      briefingDeferralBlock(run, close, reworded, reworded.input).input.outcome,
      "DEFERRED",
    );
    const noSymbol = {
      ...sent,
      input: { outcome: "REJECTED", reason: "Other words." },
    };
    const viaOpenCase = briefingDeferralBlock(
      run,
      close,
      noSymbol,
      noSymbol.input,
      {
        symbol: "BCP.LS",
      },
    );
    assert.equal(viaOpenCase.input.outcome, "DEFERRED");
    const nextCase = { ...sent, input: { ...sent.input, symbol: "ZZZZ.US" } };
    assert.equal(
      briefingDeferralBlock(run, close, nextCase, nextCase.input),
      nextCase,
    );
  });

  it("leaves a first close, another failure, or another tool untouched", () => {
    const empty = { failedThisPass: new Map() };
    assert.equal(briefingDeferralBlock(empty, close, sent, sent.input), sent);
    const other = {
      failedThisPass: new Map([
        [failureKey(sent.name, sent.input), "NO_ACTIVE_CASE: x"],
      ]),
    };
    assert.equal(briefingDeferralBlock(other, close, sent, sent.input), sent);
    assert.equal(
      briefingDeferralBlock(other, { name: "get_company_deep_dive" }, sent, {}),
      sent,
    );
  });

  it("a deferral skips the Gap check but keeps the symbol rules", () => {
    const activeCase = {
      symbol: "BCP.LS",
      findings: {
        "industry:NetDebtToEBITDACurrent": { value: null, gap: true },
      },
    };
    assert.equal(
      validateDecision(
        { symbol: "BCP.LS", reason: "Deferred by code." },
        activeCase,
        [],
        {
          briefing: false,
        },
      ),
      true,
    );
    assert.throws(
      () =>
        validateDecision(
          { symbol: "XYZ.US", reason: "Deferred." },
          activeCase,
          [],
          {
            briefing: false,
          },
        ),
      /DECISION_SYMBOL_MISMATCH/,
    );
  });

  it("a model DEFERRED gets its gaps written in by code; the code deferral skips the Gap check", async () => {
    const store = createMemoryResearchStore();
    await store.claimSymbol("ZZZZ.US", new Date("2026-12-09T10:00:00Z"));
    const open = await store.getOpenCase();
    await store.saveCase({
      ...open,
      findings: { dcf: { status: "NOT_AVAILABLE" } },
    });
    const model = await closeOpenResearchCase(store, {
      outcome: "DEFERRED",
      reason: "Buydy returned no usable fields",
    });
    assert.equal(model.error, undefined);
    assert.equal(model.status, "DEFERRED");
    assert.match(model.reason, /Buydy returned no usable fields Gaps: /);
    const codeStore = createMemoryResearchStore();
    await codeStore.claimSymbol("ZZZZ.US", new Date("2026-12-09T10:00:00Z"));
    const codeOpen = await codeStore.getOpenCase();
    await codeStore.saveCase({ ...codeOpen, findings: { dcf: { status: "NOT_AVAILABLE" } } });
    const code = await closeOpenResearchCase(codeStore, {
      outcome: "DEFERRED",
      reason: CODE_BRIEFING_DEFERRAL_REASON,
    });
    assert.equal(code.error, undefined);
    assert.equal(code.status, "DEFERRED");
  });
});

describe("close validation on the 2026-12-10 live closes", () => {
  const stored = {
    PriceToEarningsCurrent: { value: 13 },
    "sector:PriceToEarningsCurrent": { value: 0.53 },
  };

  it("a clause after a filing clause in the same field is about filings (MZTF.TA)", () => {
    const reason =
      '{"catalystAndFilingCheck":"filing extraction returned UNREADABLE; no usable numbers available","cashAndBalanceSheetCheck":"DCF quality HIGH"}';
    assert.doesNotMatch(nonFilingText(reason), /no usable numbers/);
    assert.match(
      nonFilingText("DCF fails; no usable numbers on the case."),
      /no usable numbers/,
    );
    assert.throws(
      () =>
        validateDecision(
          { symbol: "MZTF.TA", reason },
          { symbol: "MZTF.TA", findings: stored },
        ),
      /BRIEFING_GAP/,
      "only the gaps are owed, not a contradiction",
    );
  });

  it("'no peer comparison possible' is not a claim that percentiles are missing (ABG.JSE)", () => {
    const activeCase = { symbol: "ABG.JSE", findings: stored };
    const reason =
      "P/E raw, P/E sector percentile read. Duel: no peer comparison possible.";
    assert.throws(
      () => validateDecision({ symbol: "ABG.JSE", reason }, activeCase),
      /BRIEFING_GAP/,
    );
    assert.throws(
      () =>
        validateDecision(
          {
            symbol: "ABG.JSE",
            reason: `${reason} No peer percentiles stored.`,
          },
          activeCase,
        ),
      /BRIEFING_CONTRADICTION/,
    );
  });

  it("a refused contradiction tells the model what to fix", async () => {
    const store = createMemoryResearchStore();
    await store.claimSymbol("ABG.JSE", new Date("2026-12-10T09:30:00Z"));
    const open = await store.getOpenCase();
    await store.saveCase({ ...open, findings: stored });
    const result = await closeOpenResearchCase(store, {
      outcome: "REJECTED",
      reason: "No usable numbers on this name.",
    });
    assert.equal(result.error, "BRIEFING_CONTRADICTION");
    assert.match(result.summary, /^ABG\.JSE has stored raw metrics/);
  });

  it("REJECTED and DEFERRED closes get their missing gaps written in; a BUY stays strict", async () => {
    const fresh = async (symbol) => {
      const store = createMemoryResearchStore();
      await store.claimSymbol(symbol, new Date("2026-12-10T09:30:00Z"));
      const open = await store.getOpenCase();
      await store.saveCase({ ...open, findings: stored });
      return store;
    };
    const rejected = await closeOpenResearchCase(await fresh("SNT.JSE"), {
      outcome: "REJECTED",
      reason: "Cash quality N/A; buy bar fails.",
    });
    assert.equal(rejected.error, undefined);
    assert.equal(rejected.status, "REJECTED");
    const deferred = await closeOpenResearchCase(await fresh("SNT.JSE"), {
      outcome: "DEFERRED",
      reason: "Cash quality N/A; buy bar fails.",
    });
    assert.equal(deferred.error, undefined);
    assert.equal(deferred.status, "DEFERRED");
    const strict = await closeOpenResearchCase(await fresh("SNT.JSE"), {
      outcome: "BUY",
      reason: "Cash quality N/A; buy bar fails.",
    });
    assert.equal(strict.error, "BRIEFING_GAP");
  });
});

describe("stray tickers in a reject or defer reason", () => {
  const openCase = async () => {
    const store = createMemoryResearchStore();
    await store.claimSymbol("LNR.TO", new Date("2026-12-17T10:00:00Z"));
    return store;
  };

  it("takes another ticker out when the reason also names the open case", async () => {
    const closed = await closeOpenResearchCase(await openCase(), {
      outcome: "REJECTED",
      reason: "LNR.TO cash quality fails; unlike FFH.TO it has no buyback.",
    });
    assert.equal(closed.error, undefined);
    assert.equal(closed.status, "REJECTED");
    assert.doesNotMatch(closed.reason, /FFH\.TO/);
    assert.match(closed.reason, /unlike another name/);
  });

  it("still refuses a reason about another ticker alone, and any buy that names one", async () => {
    const elsewhere = await closeOpenResearchCase(await openCase(), {
      outcome: "DEFERRED",
      reason: "FFH.TO has DCF quality N/A.",
    });
    assert.equal(elsewhere.error, "DECISION_SYMBOL_MISMATCH");
    const buy = await closeOpenResearchCase(await openCase(), {
      outcome: "QUALIFIED",
      reason: "LNR.TO beats FFH.TO.",
    });
    assert.equal(buy.error, "DECISION_SYMBOL_MISMATCH");
  });
});
