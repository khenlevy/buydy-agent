import assert from "node:assert/strict";
import { test } from "node:test";
import { isDcfExcludedFinancial } from "../../src/index.js";

const excluded = (Industry) => isDcfExcludedFinancial({ Industry });

test("banks, brokers, lenders and insurers are excluded from a DCF", () => {
  for (const industry of [
    "Banks - Regional",
    " Banks - Regional",
    "Capital Markets",
    "Credit Services",
    "Financial Conglomerates",
    "Insurance - Life",
  ]) {
    assert.equal(excluded(industry), true, industry);
  }
});

test("other companies and a missing industry are not", () => {
  for (const industry of [
    "Asset Management",
    "Insurance Brokers",
    "Financial Data & Stock Exchanges",
    "Telecom Services",
    "",
    null,
  ]) {
    assert.equal(excluded(industry), false, String(industry));
  }
  assert.equal(isDcfExcludedFinancial(null), false);
});
