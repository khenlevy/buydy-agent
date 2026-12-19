import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateBookCheck } from "../../src/decisions/bookCheck.js";
import { evaluateFilingWindow } from "../../src/decisions/filingWindow.js";
import { evaluateLiquidity } from "../../src/decisions/liquidity.js";
import { evaluateConcentration } from "../../src/decisions/concentration.js";
import { evaluateThesisDelta } from "../../src/decisions/thesisDelta.js";
import {
  decideCloseGuard,
  evaluateEntryDecision,
} from "../../src/decisions/evaluateEntryDecision.js";

describe("entry decision checks", () => {
  it("blocks an existing holding, same-ISIN listing, working order, and add-to-loser", () => {
    const blocked = evaluateBookCheck({
      candidateSymbol: "TEL.OL",
      candidateIsin: "NO0010063308",
      issuerListings: ["TEL.OL", "0G8C.LSE"],
      positions: [
        { buydySymbol: "0G8C.LSE", marketValue: 2000, unrealizedPnl: -50 },
      ],
      openOrders: [{ buydySymbol: "TEL.OL", status: "working" }],
    });
    assert.equal(blocked.ok, false);
    assert.ok(blocked.reasons.includes("same_issuer_other_listing"));
    assert.ok(blocked.reasons.includes("working_order_exists"));

    const loser = evaluateBookCheck({
      candidateSymbol: "AAPL.US",
      candidateIsin: "US0378331005",
      positions: [{ buydySymbol: "AAPL.US", unrealizedPnl: -12 }],
    });
    assert.ok(loser.reasons.includes("already_held"));
    assert.ok(loser.reasons.includes("adding_to_loser"));

    const noIsin = evaluateBookCheck({
      candidateSymbol: "BKE1.MU",
      positions: [],
    });
    assert.ok(noIsin.reasons.includes("isin_unresolved"));
    assert.ok(!noIsin.reasons.includes("same_issuer_other_listing"));
  });

  it("blocks a recent earnings filing and a recent unreachable filing", () => {
    const now = new Date("2026-10-25T12:00:00Z");
    const events = evaluateFilingWindow({
      now,
      items: [
        {
          id: "1",
          classification: "earnings",
          publishedAt: "2026-10-22T00:00:00Z",
          access: "reachable_metadata",
        },
      ],
    });
    assert.ok(events.reasons.includes("filing_event_window"));

    const unreachable = evaluateFilingWindow({
      now,
      items: [
        {
          id: "2",
          classification: "other",
          publishedAt: "2026-10-10T00:00:00Z",
          access: "unreachable",
          reasonCode: "no_attachment_url",
        },
      ],
    });
    assert.ok(unreachable.reasons.includes("filing_unreachable"));

    const stale = evaluateFilingWindow({
      now,
      items: [
        {
          id: "3",
          classification: "other",
          publishedAt: "2026-08-01T00:00:00Z",
          access: "unreachable",
        },
      ],
    });
    assert.equal(stale.ok, true);
  });

  it("blocks unknown or oversized notional versus ADV", () => {
    const unknown = evaluateLiquidity({ notionalUsd: 1000 });
    assert.ok(unknown.reasons.includes("liquidity_unknown"));
    const big = evaluateLiquidity({
      notionalUsd: 10_000,
      averageDailyDollarVolume20Usd: 50_000,
      maxAdvPct: 5,
    });
    assert.ok(big.reasons.includes("liquidity_exceeded"));
    const ok = evaluateLiquidity({
      notionalUsd: 1_000,
      averageDailyDollarVolume20Usd: 100_000,
      maxAdvPct: 5,
    });
    assert.equal(ok.ok, true);
  });

  it("blocks sector overlap, missing sector, and unmapped holdings", () => {
    const overlap = evaluateConcentration({
      notionalUsd: 10_000,
      accountEquityUsd: 100_000,
      candidateSector: "Banks",
      candidateCountry: "Norway",
      holdings: [{ mapped: true, sector: "Banks", country: "Norway", marketValue: 35_000 }],
    });
    assert.ok(overlap.reasons.includes("sector_concentration"));

    const missing = evaluateConcentration({
      notionalUsd: 1_000,
      accountEquityUsd: 100_000,
      candidateSector: null,
      holdings: [],
    });
    assert.ok(missing.reasons.includes("sector_unknown"));

    const unmapped = evaluateConcentration({
      notionalUsd: 1_000,
      accountEquityUsd: 100_000,
      candidateSector: "Banks",
      holdings: [{ mapped: false, ticker: "XYZ", marketValue: 5_000 }],
    });
    assert.ok(unmapped.reasons.includes("book_sector_unmapped"));
  });

  it("caps the same industry and a uranium theme across exchanges", () => {
    const thirdSoftware = evaluateConcentration({
      notionalUsd: 1_000,
      accountEquityUsd: 100_000,
      candidateSector: "Technology",
      candidateIndustry: "Software - Application",
      candidateName: "Adobe",
      holdings: [
        {
          mapped: true,
          sector: "Technology",
          industry: "Software - Application",
          name: "Microsoft",
          marketValue: 1_000,
        },
        {
          mapped: true,
          sector: "Technology",
          industry: "Software - Application",
          name: "Oracle",
          marketValue: 1_000,
        },
      ],
    });
    assert.ok(thirdSoftware.reasons.includes("industry_concentration"));

    const thirdUranium = evaluateConcentration({
      notionalUsd: 1_000,
      accountEquityUsd: 100_000,
      candidateSector: "Basic Materials",
      candidateIndustry: "Other Precious Metals & Mining",
      candidateName: "Boss Uranium",
      holdings: [
        {
          mapped: true,
          sector: "Energy",
          industry: "Uranium",
          name: "Cameco",
          marketValue: 1_000,
        },
        {
          mapped: true,
          sector: "Basic Materials",
          industry: "Other Industrial Metals & Mining",
          name: "Paladin Uranium",
          marketValue: 1_000,
        },
      ],
    });
    assert.ok(thirdUranium.reasons.includes("theme_concentration"));

    const software = evaluateConcentration({
      notionalUsd: 1_000,
      accountEquityUsd: 100_000,
      candidateSector: "Technology",
      candidateIndustry: "Software - Application",
      candidateName: "Adobe",
      holdings: [
        {
          mapped: true,
          sector: "Energy",
          industry: "Uranium",
          name: "Cameco",
          marketValue: 1_000,
        },
      ],
    });
    assert.equal(software.reasons.includes("theme_concentration"), false);
    assert.equal(software.reasons.includes("industry_concentration"), false);

    const goldman = evaluateConcentration({
      notionalUsd: 1_000,
      accountEquityUsd: 100_000,
      candidateSector: "Financial Services",
      candidateIndustry: "Capital Markets",
      candidateName: "Goldman Sachs",
      holdings: [
        { mapped: true, sector: "Basic Materials", industry: "Gold", name: "Newmont", marketValue: 1_000 },
      ],
    });
    assert.equal(goldman.reasons.includes("theme_concentration"), false);
  });

  it("allows a first buy and invalidates when DCF quality is N/A or upside flips", () => {
    const fresh = evaluateThesisDelta({ thesis: null, currentDcf: { quality: "HIGH", upsidePct: 0.4 } });
    assert.equal(fresh.ok, true);
    assert.equal(fresh.facts.status, "no_prior_thesis");

    const na = evaluateThesisDelta({
      thesis: { payload: { dcfQuality: "HIGH", upsidePct: 0.2, status: "open" } },
      currentDcf: { quality: "N/A", upsidePct: null },
    });
    assert.ok(na.reasons.includes("thesis_invalidated"));

    const flip = evaluateThesisDelta({
      thesis: { payload: { dcfQuality: "LOW", upsidePct: 0.1, status: "open" } },
      currentDcf: { quality: "LOW", upsidePct: -0.05 },
    });
    assert.ok(flip.reasons.includes("thesis_invalidated"));
  });

  it("skips sells and fails closed when the provider is missing", async () => {
    const sell = await evaluateEntryDecision({
      order: { buydySymbol: "AAPL.US", side: "SELL", quantity: 1, limitPrice: 10 },
    });
    assert.equal(sell.skipped, true);
    assert.equal(sell.ok, true);

    const missing = await evaluateEntryDecision({
      order: { buydySymbol: "AAPL.US", side: "BUY", quantity: 1, limitPrice: 10 },
      broker: { getAccountSummary: async () => ({}), getPositions: async () => [] },
    });
    assert.equal(missing.ok, false);
    assert.ok(missing.reasons.includes("entry_decision_unavailable"));
  });

  it("refuses a secondary listing and names the main one; a held copy blocks the main line", async () => {
    const broker = (positions = []) => ({
      getAccountSummary: async () => ({ cash: 100_000, netLiquidationUsd: 100_000 }),
      getPositions: async () => positions,
      listOpenOrders: async () => [],
    });
    const nokiaRole = (symbol) => ({
      isPrimary: symbol === "NOKIA.HE",
      primarySymbol: "NOKIA.HE",
      primaryHeld: true,
      basis: "primary_ticker",
      issuerIsin: "FI0009000681",
      listings: ["NOKIA.HE", "NOKIA.ST", "0HAF.LSE"],
    });
    const provider = {
      getCompanyDeepDive: async ({ symbols }) => ({
        companies: symbols.map((symbol) => ({
          symbol,
          company: { symbol, isin: "FI0009000681", sector: "Technology", country: "Finland" },
          metrics: { listingRole: nokiaRole(symbol) },
        })),
      }),
    };
    const common = {
      thesis: null,
      policy: { liveRules: [] },
      avoidSymbols: [],
      decisionInputs: { isin: "FI0009000681", marketCapUsd: 20_000_000_000 },
    };

    const secondary = await evaluateEntryDecision({
      order: { buydySymbol: "NOKIA.ST", side: "BUY", quantity: 10, limitPrice: 5 },
      broker: broker(),
      provider,
      ...common,
    });
    assert.equal(secondary.ok, false);
    assert.ok(secondary.reasons.includes("secondary_listing"));
    assert.equal(secondary.checks.book.facts.primarySymbol, "NOKIA.HE");

    const main = await evaluateEntryDecision({
      order: { buydySymbol: "NOKIA.HE", side: "BUY", quantity: 10, limitPrice: 5 },
      broker: broker(),
      provider,
      ...common,
    });
    assert.equal(main.reasons.includes("secondary_listing"), false);
    assert.equal(main.checks.book.facts.primarySymbol, "NOKIA.HE");

    // Holding a London copy with another ticker (like 8HI.F vs 6862.HK today): the main
    // line is the same company, found through the stored role.
    const heldCopy = await evaluateEntryDecision({
      order: { buydySymbol: "NOKIA.HE", side: "BUY", quantity: 10, limitPrice: 5 },
      broker: broker([{ buydySymbol: "0HAF.LSE", marketValue: 500, unrealizedPnl: 3 }]),
      provider,
      ...common,
    });
    assert.ok(heldCopy.reasons.includes("same_issuer_other_listing"));

    // No stored role yet (scanner has not run): not refused for the listing.
    const unknown = evaluateBookCheck({
      candidateSymbol: "TEL.OL",
      candidateIsin: "NO0010063308",
      listingRole: null,
    });
    assert.equal(unknown.reasons.includes("secondary_listing"), false);
  });

  it("branches on minutes left: proceed, skip the read, or refuse at the close", async () => {
    assert.deepEqual(decideCloseGuard(30, 10), { minutesRemaining: 30, action: "proceed" });
    assert.deepEqual(decideCloseGuard(10, 10), { minutesRemaining: 10, action: "proceed" });
    assert.equal(decideCloseGuard(9, 10).action, "skip_read");
    assert.equal(decideCloseGuard(0, 10).action, "closed");
    assert.equal(decideCloseGuard(-1, 10).action, "closed");

    let reads = 0;
    const provider = {
      getCompanyDeepDive: async () => {
        reads += 1;
        return { companies: [] };
      },
    };
    const broker = {
      getAccountSummary: async () => ({ cash: 1000, netLiquidationUsd: 1000 }),
      getPositions: async () => [],
      listOpenOrders: async () => [],
    };
    const order = { buydySymbol: "AAPL.US", side: "BUY", quantity: 1, limitPrice: 10 };
    const decisionInputs = { isin: "US0378331005", marketCapUsd: 2_000_000_000 };

    const entryOpts = {
      thesis: null,
      policy: { liveRules: [] },
      avoidSymbols: [],
    };
    const open = await evaluateEntryDecision({
      order,
      broker,
      provider,
      decisionInputs,
      minutesRemaining: 30,
      ...entryOpts,
    });
    assert.equal(reads, 1);
    assert.equal(open.closeGuard, undefined);

    const skip = await evaluateEntryDecision({
      order,
      broker,
      provider,
      decisionInputs,
      minutesRemaining: 9,
      ...entryOpts,
    });
    assert.equal(reads, 1);
    assert.equal(skip.skippedRead, true);
    assert.equal(skip.closeGuard.action, "skip_read");

    const closed = await evaluateEntryDecision({
      order,
      broker,
      provider,
      decisionInputs,
      minutesRemaining: 0,
      ...entryOpts,
    });
    assert.equal(reads, 1);
    assert.equal(closed.ok, false);
    assert.ok(closed.reasons.includes("market_closed"));
    assert.equal(closed.closeGuard.action, "closed");
  });
});
