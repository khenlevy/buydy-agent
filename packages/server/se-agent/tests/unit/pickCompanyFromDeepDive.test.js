import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pickCompanyFromDeepDive } from "../../src/decisions/portfolioManager.js";

describe("pickCompanyFromDeepDive", () => {
  it("does not reuse another company when the holding is missing from the page", () => {
    const page = {
      companies: [
        { symbol: "APA.US", company: { sector: "Energy", industry: "Oil & Gas E&P" } },
        { symbol: "CA.PA", company: { sector: "Consumer Defensive", industry: "Grocery Stores" } },
      ],
    };
    assert.equal(pickCompanyFromDeepDive(page, "ALD.AU"), null);
    assert.equal(pickCompanyFromDeepDive(page, "APA.US").symbol, "APA.US");
    assert.equal(pickCompanyFromDeepDive(page, "CA.PA").company.sector, "Consumer Defensive");
  });
});
