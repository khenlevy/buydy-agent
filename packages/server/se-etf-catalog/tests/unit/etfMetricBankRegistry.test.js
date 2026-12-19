import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ETF_CANONICAL_METRIC_DEFINITIONS,
  getCanonicalMetricDefinition,
} from "../../src/metrics/etfCanonicalMetrics.js";
import {
  ETF_PROVIDER_METRIC_DEFINITIONS,
  getProviderMetricBySourceId,
} from "../../src/metrics/etfProviderMetrics.js";
import {
  ETF_METRIC_BANK_DEFINITIONS,
  getAllEtfMetricBankMetricIds,
  ETF_METRICS_V1_0,
} from "../../src/metrics/etfMetricBankRegistry.js";
import {
  ETF_METRIC_NULL_REASONS,
  ETF_METRIC_RANKING_DIRECTIONS,
} from "../../src/metrics/etfMetricBankConstants.js";
import {
  normalizeEodhdNumericValue,
  parseEodhdNumber,
} from "../../src/metrics/normalizeEodhdValue.js";
import {
  isBondLikeEtf,
  isEquityLikeEtf,
  buildEtfApplicabilityContext,
} from "../../src/metrics/etfMetricApplicability.js";
import {
  equityEtfFundamentals,
  bondEtfFundamentals,
  youngEtfFundamentals,
  missingInputEtfFundamentals,
  malformedProviderFundamentals,
  buildPriceHistory,
  equityMetricsDoc,
} from "../fixtures/etfMetricBankFixtures.js";

describe("ETF metric bank registry", () => {
  it("defines 30 canonical metrics", () => {
    assert.equal(ETF_CANONICAL_METRIC_DEFINITIONS.length, 30);
  });

  it("has unique metric ids across the bank", () => {
    const ids = getAllEtfMetricBankMetricIds();
    assert.equal(ids.length, new Set(ids).size);
  });

  it("uses the v1 calculation version constant", () => {
    assert.equal(ETF_METRICS_V1_0, "ETF_METRICS_V1.0");
  });

  it("maps provider screener ids for marketCap", () => {
    const def = getProviderMetricBySourceId("marketCap");
    assert.ok(def);
    assert.equal(def.metricId, "provider:marketCap");
  });
});

describe("normalizeEodhdValue", () => {
  it("treats N/A as missing", () => {
    assert.equal(parseEodhdNumber("N/A"), null);
  });

  it("converts percent points to decimal fraction", () => {
    assert.equal(normalizeEodhdNumericValue(1.25, { format: "percentPoints" }), 0.0125);
  });

  it("keeps EODHD fractions as is for the percent format (expense ratio 0.0003 = 0.03%)", () => {
    assert.equal(normalizeEodhdNumericValue("0.0003", { format: "percent" }), 0.0003);
    assert.equal(
      normalizeEodhdNumericValue("1.25", { format: "percent", eodhdPercentPoints: true }),
      0.0125
    );
  });

  it("stores bond fund percentages from points (Fund_% 3.82 = 3.82%)", () => {
    const coupon = ETF_PROVIDER_METRIC_DEFINITIONS.find((d) => d.sourceMetricId === "etfCoupon");
    assert.equal(coupon.eodhdPercentPoints, true);
  });

  it("treats zero as missing when configured", () => {
    assert.equal(parseEodhdNumber(0, { zeroAsMissing: true }), null);
  });
});

describe("ETF metric applicability", () => {
  it("classifies SPY fixture as equity-like", () => {
    const ctx = buildEtfApplicabilityContext(equityEtfFundamentals);
    assert.equal(isEquityLikeEtf(ctx), true);
    assert.equal(isBondLikeEtf(ctx), false);
  });

  it("classifies AGG fixture as bond-like", () => {
    const ctx = buildEtfApplicabilityContext(bondEtfFundamentals);
    assert.equal(isBondLikeEtf(ctx), true);
    assert.equal(isEquityLikeEtf(ctx), false);
  });
});

export {
  ETF_CANONICAL_METRIC_DEFINITIONS,
  ETF_PROVIDER_METRIC_DEFINITIONS,
  ETF_METRIC_BANK_DEFINITIONS,
  ETF_METRIC_NULL_REASONS,
  ETF_METRIC_RANKING_DIRECTIONS,
  getCanonicalMetricDefinition,
  equityEtfFundamentals,
  bondEtfFundamentals,
  youngEtfFundamentals,
  missingInputEtfFundamentals,
  malformedProviderFundamentals,
  buildPriceHistory,
  equityMetricsDoc,
};
