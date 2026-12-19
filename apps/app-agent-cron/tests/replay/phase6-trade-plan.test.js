import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { executeOpenMarketBuy, formatSeatNames, TRADER_PLAYBOOK_PREFIX } from "@buydy/se-agent";
import { buildCycleContext, assembleMemoryPrefix } from "../../src/cycleContext.js";
import { composeDossierBlock } from "../../src/dossierContext.js";

const OPEN = new Date("2026-11-18T16:00:00.000Z");

describe("phase 6 trade plan", () => {
  it("keeps seat scores out of block 1 and the duel in block 4", () => {
    const seats = formatSeatNames([
      { symbol: "AAA.US", score: 0.91 },
      { symbol: "BBB.US", score: 0.2 },
    ]);
    const dossier = composeDossierBlock(
      {
        symbol: "AAA.US",
        industry: "Software",
        dossierLines: ["ValuationDCF_Upside: 0.6 | 0.8 | 0.7 | PASS"],
        extremeDailyShock: true,
      },
      {
        indexSnapshot: null,
        journalEntries: [],
      }
    ).join("\n");
    const { text } = buildCycleContext({
      at: OPEN,
      policyBlock: assembleMemoryPrefix({ policyBlock: "POLICY", seatsBlock: seats }),
      dossierBlock: dossier,
      caseReceipt: "CASE RECEIPT",
      comparison: "BOARD DUEL vs BBB.US: wins 1, losses 0, even 0, net 1.",
      bookBlock: "PORTFOLIO BOOK",
      controlTail: "WORKING MEMORY",
    });
    const seatAt = text.indexOf("SEATS");
    const dossierAt = text.indexOf("ValuationDCF_Upside");
    const caseAt = text.indexOf("CASE RECEIPT");
    const duelAt = text.indexOf("BOARD DUEL");
    const bookAt = text.indexOf("PORTFOLIO BOOK");
    const memoryAt = text.indexOf("WORKING MEMORY");
    assert.ok(text.startsWith(TRADER_PLAYBOOK_PREFIX));
    assert.ok(seatAt < dossierAt);
    assert.ok(dossierAt < caseAt);
    assert.ok(caseAt < duelAt);
    assert.ok(duelAt < bookAt);
    assert.ok(bookAt < memoryAt);
    assert.equal(text.slice(0, dossierAt).includes("0.91"), false);
    assert.match(dossier, /extremeDailyShock: true/);
    assert.match(dossier, /INDEX_REGIME: not loaded/);
    assert.match(dossier, /JOURNAL_30D: no stop-out or refusal/);

    const early = buildCycleContext({
      at: OPEN,
      policyBlock: assembleMemoryPrefix({ policyBlock: "POLICY", seatsBlock: seats }),
      dossierBlock: dossier,
      caseReceipt: "CASE RECEIPT",
      comparison: "",
      bookBlock: "PORTFOLIO BOOK",
      controlTail: "WORKING MEMORY",
    });
    assert.equal(early.text.includes("BOARD DUEL"), false);
  });

  it("places a 5 percent paper order with the clamped stop and target", async () => {
    let order = null;
    const buy = await executeOpenMarketBuy({
      now: OPEN,
      allowOrderPlacement: true,
      thesis: null,
      policy: { liveRules: [] },
      avoidSymbols: [],
      row: {
        symbol: "AAPL.US",
        type: "stock",
        dcfQuality: "HIGH",
        decisionInputs: {
          isin: "US0378331005",
          marketCapUsd: 3_000_000_000,
          averageDailyDollarVolume20Usd: 5_000_000_000,
        },
        signs: {
          ValuationDCF_Upside: 0.6,
          CashROECurrent: 0.2,
          CfoToNetIncomeCurrent: 1.1,
          FCFConversionCurrent: 0.9,
        },
      },
      provider: {
        getCompanyDeepDive: async () => ({
          companies: [
            {
              symbol: "AAPL.US",
              company: { sector: "Technology", country: "US" },
              listing: { country: "US", currency: "USD" },
              technicals: { atr14: 2, "52WeekHigh": 120, "52WeekLow": 80 },
              metrics: {
                ValuationDCF_Upside: 0.6,
                CashROECurrent: 0.2,
                CfoToNetIncomeCurrent: 1.1,
                FCFConversionCurrent: 0.9,
                AnalystTargetUpside: 0.5,
                valuationDCF: {
                  quality: "HIGH",
                  fairValue: 160,
                  upsidePct: 0.6,
                  currentPrice: 100,
                },
                cashQuality: {
                  quality: "HIGH",
                  cashRoe: 0.2,
                  cfoToNetIncome: 1.1,
                  fcfConversion: 0.9,
                  reasonCode: null,
                },
              },
            },
          ],
        }),
      },
      broker: {
        kind: "paper-local",
        getContractLot: async () => ({ lotSize: 1, minSize: 1, source: "simulated_whole_shares" }),
        getAccountSummary: async () => ({ netLiquidationUsd: 100_000, cash: 100_000 }),
        getPositions: async () => [],
        listOpenOrders: async () => [],
        placeOrder: async (next) => {
          order = next;
          return { status: "filled", quantity: next.quantity };
        },
      },
    });
    assert.equal(buy.placed, true, buy.reason || buy.reasons?.join(","));
    assert.equal(order.quantity, 50);
    assert.equal(order.limitPrice, 100);
    assert.equal(order.stopLossPrice, 92);
    assert.equal(order.takeProfitPrice, 128);
    assert.equal(order.quantity * order.limitPrice, 5_000);
  });
});
