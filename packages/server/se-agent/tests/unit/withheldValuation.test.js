import { test } from "node:test";
import assert from "node:assert/strict";
import { DEBT_NOT_REPORTED, INDUSTRY_UNKNOWN } from "@buydy/iso-business-types";
import { isValuationWithheld } from "../../src/decisions/portfolio/valuationCurrency.js";
import { clearsBuyQualityBar } from "../../src/decisions/buyQualityBar.js";

test("a valuation without a debt figure or an industry neither sells nor buys", () => {
  for (const reasonCode of [DEBT_NOT_REPORTED, INDUSTRY_UNKNOWN]) {
    const company = { metrics: { valuationDCF: { quality: "LOW", upsidePct: 0.9, reasonCode } } };
    assert.equal(isValuationWithheld(company), true);
    const row = {
      dcfQuality: "LOW",
      dcfReason: reasonCode,
      upsidePct: 0.9,
      cashQuality: { quality: "HIGH", cashRoe: 0.2, cfoToNetIncome: 1.1, fcfConversion: 0.8 },
    };
    assert.equal(clearsBuyQualityBar(row), false);
    assert.equal(clearsBuyQualityBar({ ...row, dcfQuality: "HIGH" }), true);
  }
  const negative = { metrics: { valuationDCF: { quality: "LOW", reasonCode: "NEG_FCF" } } };
  assert.equal(isValuationWithheld(negative), false);
});
