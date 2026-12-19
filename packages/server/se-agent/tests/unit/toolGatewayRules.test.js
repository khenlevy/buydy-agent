import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { handleToolCall } from "../../src/agent/toolGateway.js";
import { createMemoryResearchStore } from "../../src/research/researchStore.js";
import { gateResearchTool } from "../../src/research/researchController.js";

const SUNDAY = new Date("2026-11-22T08:00:00.000Z");

function call(store, name, input, pass, execute = async () => ({ companies: [] })) {
  return handleToolCall({ store, name, input, pass, now: SUNDAY, execute });
}

async function researchedCase(store, symbol, findings) {
  const claimed = await store.claimSymbol(symbol, SUNDAY, true);
  await store.saveCase({ ...claimed.case, callsUsed: 1, findings });
}

describe("handleToolCall gateway rules", () => {
  it("keeps a readiness pass on broker tools only", async () => {
    const store = createMemoryResearchStore();
    const pass = { readinessSymbol: "X.US", delivered: new Set() };
    const blocked = await call(store, "get_company_deep_dive", { symbols: ["X.US"] }, pass);
    assert.deepEqual(blocked, {
      action: "RETURN_RECEIPT",
      executed: false,
      blocked: true,
      cached: false,
      content: {
        blocked: true,
        symbol: "X.US",
        summary:
          "This pass checks whether X.US can be added. Read the account, the session, and assess_trade_decision. Do not open another name.",
      },
      progress: null,
    });
  });

  it("blocks scans and wandering tools while a researched case is open", async () => {
    const store = createMemoryResearchStore();
    await researchedCase(store, "FTK.HM", {
      "sector:FCFYieldCurrent": { status: "OBSERVED", value: 0.7 },
    });
    const pass = { delivered: new Set() };
    const scan = await call(store, "screen_etfs", {}, pass);
    assert.equal(scan.content.symbol, "FTK.HM");
    assert.match(scan.content.summary, /^Close FTK\.HM before another search\./);
    const wander = await call(store, "ask_buydy_interface", { question: "q" }, pass);
    assert.equal(wander.blocked, true);
    assert.equal(wander.content.symbol, "FTK.HM");
    const peer = await call(store, "get_metric_peer_evidence", { metric: "FCFYieldCurrent" }, pass);
    assert.equal(peer.cached, true);
    assert.equal(
      peer.content.summary,
      "FCFYieldCurrent already has a sector percentile of 0.7 on FTK.HM. Higher is a better standing. Reason from that percentile and close the case."
    );
  });

  it("sends a fund case back to its own readings", async () => {
    const store = createMemoryResearchStore();
    const claimed = await store.claimSymbol("PKW.US", SUNDAY);
    await store.saveCase({
      ...claimed.case,
      findings: { etf: { status: "OBSERVED", label: "buyback" } },
    });
    const result = await call(
      store,
      "get_metric_peer_evidence",
      { metric: "x" },
      { delivered: new Set() }
    );
    assert.match(result.content.summary, /^PKW\.US is a fund\./);
  });

  it("refuses a deep dive on a name already on the board and points at the batch leader", async () => {
    const store = createMemoryResearchStore();
    await gateResearchTool(store, {
      name: "screen_stocks_heatmap",
      input: { viewId: "top-triage-6m" },
      now: SUNDAY,
      execute: async () => ({
        companies: [{ symbol: "FTK.HM" }, { symbol: "0EC.F" }, { symbol: "SAP.XETRA" }],
      }),
    });
    const pass = {
      delivered: new Set(),
      boardSymbols: ["0EC.F"],
      heldSymbols: [],
      workingSymbols: [],
    };
    const seated = await call(store, "get_company_deep_dive", { symbols: ["0EC.F"] }, pass);
    assert.match(seated.content.summary, /^0EC\.F is already on the board or held\. Research /);
    assert.ok(seated.content.next, "the leader is named for the controller");
    assert.equal(seated.content.nextTool, undefined);
  });

  it("ends the pass when the same saved evidence is requested again", async () => {
    const store = createMemoryResearchStore();
    const pass = { delivered: new Set() };
    let runs = 0;
    const execute = async () => {
      runs += 1;
      return { disclosures: [] };
    };
    const first = await call(store, "get_company_disclosures", { symbol: "A.US" }, pass, execute);
    assert.equal(first.action, "RETURN_RECEIPT");
    assert.equal(first.progress.tool, "get_company_disclosures");
    const again = await call(store, "get_company_disclosures", { symbol: "A.US" }, pass, execute);
    assert.equal(again.action, "END_PASS");
    assert.equal(again.reason, "REPEATED_EVIDENCE");
    assert.equal(again.details.tool, "get_company_disclosures");
    assert.equal(runs, 1);
  });
});
