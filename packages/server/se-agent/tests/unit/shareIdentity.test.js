import assert from "node:assert/strict";
import test from "node:test";
import { buyInputGaps, resolveBuyDecisionInputs } from "../../src/decisions/buyDecisionInputs.js";
import { evaluateBookCheck } from "../../src/decisions/bookCheck.js";
import { sameCompanyListings } from "../../src/decisions/evaluateEntryDecision/entryLoaders.js";

const company = (corporate) => ({
  company: { name: "Matador Resources Company", isin: null, currency: "USD" },
  corporate,
  metrics: { AverageDailyDollarVolume20Usd: 1e7, atr14: 1 },
});

test("a stock without an ISIN passes with a FIGI and a name, and fails with neither", () => {
  const known = resolveBuyDecisionInputs(company({ openFigi: "BBG000JCPGZ1" }));
  assert.equal(known.isin, null);
  assert.deepEqual(buyInputGaps(known), []);
  const unknown = resolveBuyDecisionInputs(company(null));
  assert.deepEqual(buyInputGaps(unknown), ["isin_unresolved"]);
});

test("a holding of the same company on another listing is found by LEI or CIK", () => {
  const candidate = { corporate: { lei: "LEI1", cik: "0001" } };
  const book = [
    { symbol: "AAA.PA", corporate: { lei: "LEI1", cik: null } },
    { symbol: "BBB.LSE", corporate: { lei: null, cik: "0001" } },
    { symbol: "CCC.US", corporate: { lei: "LEI2", cik: null } },
    { symbol: "DDD.US", corporate: null },
  ];
  const issuerListings = sameCompanyListings(candidate, book);
  assert.deepEqual(issuerListings, ["AAA.PA", "BBB.LSE"]);
  assert.deepEqual(sameCompanyListings({ corporate: {} }, book), []);
  const check = evaluateBookCheck({
    candidateSymbol: "ZZZ.US",
    identityKnown: true,
    issuerListings,
    positions: [{ buydySymbol: "AAA.PA", quantity: 5 }],
  });
  assert.deepEqual(check.reasons, ["same_issuer_other_listing"]);
});
