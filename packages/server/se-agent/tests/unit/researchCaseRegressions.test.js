import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import {
  evidenceFromToolResult,
  formatCaseReceipt,
  receiptBody,
  stratifiedWalkSymbols,
} from "../../src/research/researchCase.js";
import { gateResearchTool, nextFreshSymbol } from "../../src/research/researchController.js";
import { createMemoryResearchStore } from "../../src/research/researchStore.js";

const WALL = Date.parse("2026-10-29T17:00:00.000Z");
const ASIA_OPEN = new Date("2026-10-29T02:00:00.000Z");
const LATER = new Date("2026-11-02T17:00:00.000Z");

function cashOnlyDive() {
  return {
    companies: [
      {
        symbol: "AAA.US",
        models: { dcf: { upsidePct: 0.6, quality: "HIGH" } },
        metrics: {
          cashQuality: {
            cashRoe: 0.2,
            cfoToNetIncome: 1.1,
            fcfConversion: 0.9,
            quality: "HIGH",
          },
        },
      },
    ],
  };
}

function withWallClock(fn) {
  mock.timers.enable({ apis: ["Date"], now: WALL });
  try {
    return fn();
  } finally {
    mock.timers.reset();
  }
}

describe("buy bar line when cash ratios live only on the cash-quality record", () => {
  it("prints the cleared bar from the record instead of throwing", () => {
    const evidence = evidenceFromToolResult("get_company_deep_dive", cashOnlyDive());
    assert.match(
      evidence.summary,
      /Buy bar: CLEARS \(DCF HIGH 60%, CashROE 20%, CFO\/NI 1\.1x, FCFConv 0\.9x\)/
    );
    const receipt = formatCaseReceipt({
      symbol: "AAA.US",
      status: "OPEN",
      findings: evidence.findings,
    });
    assert.match(receipt, /- Buy bar: CLEARS \(DCF HIGH 60%, CashROE 20%/);
  });
});

describe("the injected clock is the one the research case reads", () => {
  it("receiptBody withholds a DCF that is older than 72h at the given now", () => {
    const body = withWallClock(() => {
      const evidence = evidenceFromToolResult("get_company_deep_dive", {
        companies: [
          {
            symbol: "AAA.US",
            models: {
              dcf: {
                upsidePct: 0.6,
                quality: "HIGH",
                sourceAsOf: "2026-10-29T00:00:00.000Z",
              },
            },
            metrics: {
              CashROECurrent: 0.2,
              CfoToNetIncomeCurrent: 1.1,
              FCFConversionCurrent: 0.9,
              cashQuality: {
                cashRoe: 0.2,
                cfoToNetIncome: 1.1,
                fcfConversion: 0.9,
                quality: "HIGH",
              },
            },
          },
        ],
      });
      return receiptBody(
        { ...evidence, summary: "DCF: OBSERVED. rest", fingerprint: "fp" },
        false,
        LATER
      );
    });
    assert.match(body.summary, /price-linked DCF withheld/);
  });

  it("gateResearchTool names the next action at the given now", async () => {
    mock.timers.enable({ apis: ["Date"], now: WALL });
    try {
      const store = createMemoryResearchStore();
      const result = await gateResearchTool(store, {
        name: "get_company_deep_dive",
        input: { symbols: ["AAPL.US"] },
        now: LATER,
        execute: async () => ({
          companies: [
            {
              symbol: "AAPL.US",
              models: {
                dcf: {
                  upsidePct: 0.6,
                  quality: "HIGH",
                  sourceAsOf: "2026-10-28T00:00:00.000Z",
                },
              },
              metrics: { PriceChange1Y: 0.1 },
            },
          ],
        }),
      });
      assert.match(result.content.nextAction, /older than 72h; refresh before closing/);
    } finally {
      mock.timers.reset();
    }
  });

  it("the triage walk keeps a post-sale cooldown that is still open at the given now", () => {
    const percentiles = {
      sector: {
        LoserDislocationScore: 0.9,
        PriceChange6M: 0.4,
        FCFYieldCurrent: 0.5,
        MultipleCompression1Y: 0.5,
        NetDebtToEBITDACurrent: 0.6,
      },
    };
    const row = {
      symbol: "BHP.AU",
      sector: "Materials",
      dcfQuality: "HIGH",
      raw: { LoserDislocationScore: 4, ValuationDCF_Upside: 0.9 },
      cashQuality: {
        quality: "HIGH",
        cashRoe: 0.3,
        cfoToNetIncome: 1.2,
        fcfConversion: 0.8,
      },
      percentiles,
    };
    const cooling = {
      ...row,
      postSaleCooldownUntil: "2026-10-29T10:00:00.000Z",
    };
    const walk = (triageRows) =>
      withWallClock(() => stratifiedWalkSymbols({ triageRows }, ASIA_OPEN, {}));
    assert.deepEqual(walk([row]), ["BHP.AU"]);
    assert.deepEqual(walk([cooling]), []);
  });
});

describe("nextFreshSymbol", () => {
  it("treats a null skip list as empty instead of throwing", async () => {
    const store = createMemoryResearchStore();
    assert.equal(await nextFreshSymbol(store, { skip: null, now: ASIA_OPEN }), null);
  });
});
