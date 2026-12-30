import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openExchangesByClose } from "@buydy/iso-opening-hours";
import { beginResearchPass } from "@buydy/se-agent";
import { buildCycleContext } from "../../src/cycleContext.js";
import { loadOpportunityIndex } from "../../src/opportunityIndex.js";
import { createReplayStore } from "./harness.js";

const NOW = new Date("2026-11-18T20:00:00.000Z");

describe("phase 4 index routing", () => {
  it("opens the first round-robin name and prints its dossier before the book", async () => {
    const venue = openExchangesByClose(NOW)[0];
    assert.ok(venue, "an exchange is open at the fixture time");
    const exchange = venue.exchange;
    const { db, store } = createReplayStore();
    const rows = [
      {
        symbol: `ENGC.${exchange}`,
        assetType: "STOCK",
        exchange,
        sector: "Energy",
        archetype: "CONTAGION_PLUNGE",
        rankScore: 0.4,
        buyBarEligible: true,
        failedChecks: [],
        pendingChecks: [],
        dossierLines: ["ENGC: 1 |  |  | PASS"],
      },
      {
        symbol: `HLTH.${exchange}`,
        assetType: "STOCK",
        exchange,
        sector: "Health",
        archetype: "CONTAGION_PLUNGE",
        rankScore: 0.99,
        buyBarEligible: true,
        failedChecks: [],
        pendingChecks: [],
        dossierLines: ["HLTH: 1 |  |  | PASS"],
      },
      {
        // A copy line of a multi-listed company: never a candidate, even ranked first.
        symbol: `AAAA.${exchange}`,
        assetType: "STOCK",
        exchange,
        sector: "Energy",
        archetype: "CONTAGION_PLUNGE",
        rankScore: 1,
        buyBarEligible: true,
        failedChecks: [],
        pendingChecks: [],
        dossierLines: ["AAAA: 1 |  |  | PASS"],
        isPrimaryListing: false,
        primarySymbol: "AAAA.HE",
      },
    ];
    await db.collection("agent_opportunity_index").insertMany(rows);
    const indexDocs = await loadOpportunityIndex(
      {
        async readOpportunityIndex(exchanges) {
          const keys = new Set((exchanges || []).map((key) => String(key).toUpperCase()));
          return db
            .documents("agent_opportunity_index")
            .filter(
              (doc) =>
                keys.has(String(doc.exchange || "").toUpperCase()) && doc.isPrimaryListing !== false
            );
        },
      },
      NOW
    );
    assert.equal(
      indexDocs.some((row) => row.symbol === `AAAA.${exchange}`),
      false,
      "a secondary listing stays out of the index load"
    );
    const begun = await beginResearchPass(store, NOW, true, {
      untilStop: true,
      indexDocs,
    });
    assert.equal(begun.case.symbol, `ENGC.${exchange}`);
    const dossierBlock = indexDocs
      .find((row) => row.symbol === begun.case.symbol)
      .dossierLines.join("\n");
    const { text } = buildCycleContext({
      at: NOW,
      policyBlock: "POLICY",
      dossierBlock,
      caseReceipt: "CASE RECEIPT",
      bookBlock: "PORTFOLIO BOOK",
      controlTail: "CTRL",
    });
    assert.ok(text.indexOf("ENGC: 1 |  |  | PASS") < text.indexOf("CASE RECEIPT"));
    assert.ok(text.indexOf("CASE RECEIPT") < text.indexOf("PORTFOLIO BOOK"));
    assert.ok(text.indexOf("PORTFOLIO BOOK") < text.indexOf("CTRL"));
  });
});
