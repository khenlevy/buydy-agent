import {
  ETF_METRIC_RANKING_DIRECTIONS,
  ETF_METRIC_SOURCES,
  ETF_METRIC_UNITS,
} from "./etfMetricBankConstants.js";
import { ETF_APPLICABILITY } from "./etfCanonicalMetrics.js";

const R = ETF_METRIC_RANKING_DIRECTIONS;

const percentPointProvider = (id, label, group, path, description, extra = {}) => ({
  metricId: id,
  sourceMetricId: id,
  label,
  group,
  unit: ETF_METRIC_UNITS.PERCENT,
  source: ETF_METRIC_SOURCES.EODHD,
  rankingDirection: ETF_METRIC_RANKING_DIRECTIONS.DESCRIPTIVE,
  dataRoot: "fundamentals",
  path,
  format: "percentPoints",
  description,
  applicability: extra.applicability ?? ETF_APPLICABILITY.ALL,
  ...extra,
});

const fundamentalsNumber = (id, label, group, path, description, extra = {}) => ({
  metricId: `provider:${id}`,
  sourceMetricId: id,
  label,
  group,
  unit: ETF_METRIC_UNITS.RATIO,
  source: ETF_METRIC_SOURCES.EODHD,
  rankingDirection: ETF_METRIC_RANKING_DIRECTIONS.DESCRIPTIVE,
  dataRoot: "fundamentals",
  path,
  description,
  applicability: extra.applicability ?? ETF_APPLICABILITY.ALL,
  ...extra,
});

const buydyMetric = (id, label, group, description, extra = {}) => ({
  metricId: `provider:${id}`,
  sourceMetricId: id,
  label,
  group,
  unit: ETF_METRIC_UNITS.PERCENT,
  source: ETF_METRIC_SOURCES.BUYDY,
  rankingDirection: ETF_METRIC_RANKING_DIRECTIONS.DESCRIPTIVE,
  dataRoot: "metrics",
  path: extra.path || ["metrics", id],
  description,
  applicability: extra.applicability ?? ETF_APPLICABILITY.ALL,
  ...extra,
});

/**
 * Numeric provider metrics materialized into etf_metrics.
 * Paths align with apps/app-stocks-api/src/etf/etfFieldRegistry.js.
 */
export const ETF_PROVIDER_METRIC_DEFINITIONS = Object.freeze([
  fundamentalsNumber(
    "marketCap",
    "Market cap (AUM)",
    "Overview",
    ["fundamentals", "ETF_Data", "TotalAssets"],
    "Total assets under management from EODHD",
    { unit: ETF_METRIC_UNITS.USD, rankingDirection: R.HIGHER_IS_BETTER }
  ),
  fundamentalsNumber(
    "peRatio",
    "P/E",
    "Overview",
    [
      "fundamentals",
      "ETF_Data",
      "Valuations_Growth",
      "Valuations_Rates_Portfolio",
      "Price/Prospective Earnings",
    ],
    "EODHD portfolio prospective P/E aggregate",
    { unit: ETF_METRIC_UNITS.MULTIPLE, rankingDirection: R.LOWER_IS_BETTER }
  ),
  fundamentalsNumber(
    "dividendYield",
    "Dividend yield",
    "Overview",
    ["fundamentals", "ETF_Data", "Yield"],
    "EODHD trailing yield snapshot",
    {
      unit: ETF_METRIC_UNITS.PERCENT,
      format: "percent",
      eodhdPercentPoints: true,
      rankingDirection: R.HIGHER_IS_BETTER,
    }
  ),
  fundamentalsNumber(
    "etfExpenseRatio",
    "Expense ratio",
    "ETF Details",
    ["fundamentals", "ETF_Data", "NetExpenseRatio"],
    "EODHD net expense ratio",
    { unit: ETF_METRIC_UNITS.PERCENT, format: "percent", rankingDirection: R.LOWER_IS_BETTER }
  ),
  fundamentalsNumber(
    "etfTurnover",
    "Holdings turnover",
    "ETF Details",
    ["fundamentals", "ETF_Data", "AnnualHoldingsTurnover"],
    "EODHD annual portfolio turnover",
    {
      unit: ETF_METRIC_UNITS.PERCENT,
      format: "percent",
      zeroAsMissing: true,
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  fundamentalsNumber(
    "etfOngoingCharge",
    "Ongoing charge",
    "ETF Details",
    ["fundamentals", "ETF_Data", "Ongoing_Charge"],
    "EODHD ongoing charge",
    {
      unit: ETF_METRIC_UNITS.PERCENT,
      format: "percent",
      zeroAsMissing: true,
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  fundamentalsNumber(
    "etfAverageMktCap",
    "Avg mkt cap (M)",
    "ETF Details",
    ["fundamentals", "ETF_Data", "Average_Mkt_Cap_Mil"],
    "EODHD average market cap of holdings (millions USD)",
    { unit: ETF_METRIC_UNITS.USD, scaleMultiplier: 1_000_000 }
  ),
  fundamentalsNumber(
    "etfMaxAnnualMgmtCharge",
    "Max annual mgmt charge",
    "ETF Details",
    ["fundamentals", "ETF_Data", "Max_Annual_Mgmt_Charge"],
    "EODHD max annual management charge",
    { unit: ETF_METRIC_UNITS.PERCENT, format: "percent", rankingDirection: R.LOWER_IS_BETTER }
  ),
  fundamentalsNumber(
    "etfMorningstarRating",
    "Morningstar rating",
    "ETF Details",
    ["fundamentals", "ETF_Data", "MorningStar", "Ratio"],
    "Morningstar star rating",
    { unit: ETF_METRIC_UNITS.RATIO }
  ),
  fundamentalsNumber(
    "etfSustainabilityRating",
    "Sustainability rating",
    "ETF Details",
    ["fundamentals", "ETF_Data", "MorningStar", "Sustainability_Ratio"],
    "Morningstar sustainability rating",
    { unit: ETF_METRIC_UNITS.RATIO }
  ),
  fundamentalsNumber(
    "etfBeta",
    "Beta",
    "Technicals",
    ["fundamentals", "Technicals", "Beta"],
    "EODHD 5-year levered beta",
    { unit: ETF_METRIC_UNITS.RATIO }
  ),
  fundamentalsNumber(
    "etf52WkHigh",
    "52W high",
    "Technicals",
    ["fundamentals", "Technicals", "52WeekHigh"],
    "EODHD 52-week high",
    { unit: ETF_METRIC_UNITS.USD }
  ),
  fundamentalsNumber(
    "etf52WkLow",
    "52W low",
    "Technicals",
    ["fundamentals", "Technicals", "52WeekLow"],
    "EODHD 52-week low",
    { unit: ETF_METRIC_UNITS.USD }
  ),
  fundamentalsNumber(
    "etf50DMA",
    "50-day MA",
    "Technicals",
    ["fundamentals", "Technicals", "50DayMA"],
    "EODHD 50-day moving average",
    { unit: ETF_METRIC_UNITS.USD }
  ),
  fundamentalsNumber(
    "etf200DMA",
    "200-day MA",
    "Technicals",
    ["fundamentals", "Technicals", "200DayMA"],
    "EODHD 200-day moving average",
    { unit: ETF_METRIC_UNITS.USD }
  ),
  fundamentalsNumber(
    "etfHoldingsCount",
    "Holdings count",
    "Holdings",
    ["fundamentals", "ETF_Data", "Holdings_Count"],
    "EODHD reported holdings count",
    { unit: ETF_METRIC_UNITS.COUNT }
  ),
  percentPointProvider(
    "etfVolatility1Y",
    "1Y volatility",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "1y_Volatility"],
    "EODHD 1-year volatility (percent points → stored decimal)",
    { rankingDirection: R.LOWER_IS_BETTER, zeroAsMissing: true, minFundAgeYears: 1 }
  ),
  // EODHD Returns_YTD and Returns_1Y are plain trailing total returns. Returns_3Y, _5Y and
  // _10Y are trailing total returns already annualized (EODHD ETF fundamentals glossary).
  // All are in percent points. EODHD sends 0 where it has no value (a fund too young for
  // the period, or no data), so an exact 0 is read as missing: on active US ETFs 1,044 of
  // 1,083 zero 10Y returns and 890 of 1,080 zero 1Y volatilities were on funds younger than
  // the period, and 3y_ExpReturn is 0 on every doc. YTD keeps its zeros (real in early January).
  percentPointProvider(
    "etfReturn1Y",
    "Total return 1Y",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "Returns_1Y"],
    "EODHD 1-year trailing total return",
    { rankingDirection: R.HIGHER_IS_BETTER, zeroAsMissing: true, minFundAgeYears: 1 }
  ),
  percentPointProvider(
    "etfReturn3Y",
    "Return 3Y",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "Returns_3Y"],
    "EODHD 3-year trailing total return, annualized",
    { rankingDirection: R.HIGHER_IS_BETTER, zeroAsMissing: true, minFundAgeYears: 3 }
  ),
  percentPointProvider(
    "etfReturn5Y",
    "Return 5Y",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "Returns_5Y"],
    "EODHD 5-year trailing total return, annualized",
    { rankingDirection: R.HIGHER_IS_BETTER, zeroAsMissing: true, minFundAgeYears: 5 }
  ),
  percentPointProvider(
    "etfReturnYTD",
    "Total return YTD",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "Returns_YTD"],
    "EODHD year-to-date total return",
    { rankingDirection: R.HIGHER_IS_BETTER }
  ),
  percentPointProvider(
    "etfReturn10Y",
    "Return 10Y",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "Returns_10Y"],
    "EODHD 10-year trailing total return, annualized",
    { rankingDirection: R.HIGHER_IS_BETTER, zeroAsMissing: true, minFundAgeYears: 10 }
  ),
  percentPointProvider(
    "etfVolatility3Y",
    "3Y volatility",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "3y_Volatility"],
    "EODHD 3-year volatility (percent points → stored decimal)",
    { rankingDirection: R.LOWER_IS_BETTER, zeroAsMissing: true, minFundAgeYears: 3 }
  ),
  fundamentalsNumber(
    "etfSharpe3Y",
    "3Y Sharpe",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "3y_SharpRatio"],
    "EODHD 3-year Sharpe ratio",
    {
      unit: ETF_METRIC_UNITS.RATIO,
      rankingDirection: R.HIGHER_IS_BETTER,
      zeroAsMissing: true,
      minFundAgeYears: 3,
    }
  ),
  percentPointProvider(
    "etfExpectedReturn3Y",
    "3Y expected return",
    "Performance",
    ["fundamentals", "ETF_Data", "Performance", "3y_ExpReturn"],
    "EODHD 3-year expected return",
    { rankingDirection: R.HIGHER_IS_BETTER, zeroAsMissing: true, minFundAgeYears: 3 }
  ),
  ...[
    ["etfMegaCapWeight", "Mega cap weight", "Mega"],
    ["etfBigCapWeight", "Big cap weight", "Big"],
    ["etfMidCapWeight", "Mid cap weight", "Medium"],
    ["etfSmallCapWeight", "Small cap weight", "Small"],
    ["etfMicroCapWeight", "Micro cap weight", "Micro"],
  ].map(([id, label, key]) =>
    percentPointProvider(
      id,
      label,
      "Portfolio",
      ["fundamentals", "ETF_Data", "Market_Capitalisation", key],
      `EODHD ${label.toLowerCase()}`,
      { applicability: ETF_APPLICABILITY.EQUITY }
    )
  ),
  ...[
    ["etfCashNetAssets", "Cash net assets", "Cash"],
    ["etfStockUsNetAssets", "US stock net assets", "Stock US"],
    ["etfStockNonUsNetAssets", "Non-US stock net assets", "Stock non-US"],
    ["etfBondNetAssets", "Bond net assets", "Bond"],
    ["etfOtherNetAssets", "Other net assets", "Other"],
  ].map(([id, label, key]) =>
    percentPointProvider(
      id,
      label,
      "Allocation",
      ["fundamentals", "ETF_Data", "Asset_Allocation", key, "Net_Assets_%"],
      `EODHD ${label.toLowerCase()}`
    )
  ),
  ...[
    ["etfNorthAmericaWeight", "North America", "North America"],
    ["etfUnitedKingdomWeight", "United Kingdom", "United Kingdom"],
    ["etfEuropeDevelopedWeight", "Europe developed", "Europe Developed"],
    ["etfEuropeEmergingWeight", "Europe emerging", "Europe Emerging"],
    ["etfAfricaMiddleEastWeight", "Africa/Middle East", "Africa/Middle East"],
    ["etfJapanWeight", "Japan", "Japan"],
    ["etfAustralasiaWeight", "Australasia", "Australasia"],
    ["etfAsiaDevelopedWeight", "Asia developed", "Asia Developed"],
    ["etfAsiaEmergingWeight", "Asia emerging", "Asia Emerging"],
    ["etfLatinAmericaWeight", "Latin America", "Latin America"],
  ].map(([id, label, region]) =>
    percentPointProvider(
      id,
      label,
      "Region Exposure",
      ["fundamentals", "ETF_Data", "World_Regions", region, "Equity_%"],
      `EODHD ${label} equity weight`,
      { applicability: ETF_APPLICABILITY.EQUITY }
    )
  ),
  ...[
    ["etfBasicMaterialsWeight", "Basic materials", "Basic Materials"],
    ["etfConsumerCyclicalsWeight", "Consumer cyclicals", "Consumer Cyclicals"],
    ["etfFinancialServicesWeight", "Financial services", "Financial Services"],
    ["etfRealEstateWeight", "Real estate", "Real Estate"],
    ["etfCommunicationServicesWeight", "Communication services", "Communication Services"],
    ["etfEnergyWeight", "Energy", "Energy"],
    ["etfIndustrialsWeight", "Industrials", "Industrials"],
    ["etfTechnologyWeight", "Technology", "Technology"],
    ["etfConsumerDefensiveWeight", "Consumer defensive", "Consumer Defensive"],
    ["etfHealthcareWeight", "Healthcare", "Healthcare"],
    ["etfUtilitiesWeight", "Utilities", "Utilities"],
  ].map(([id, label, sector]) =>
    percentPointProvider(
      id,
      label,
      "Sector Exposure",
      ["fundamentals", "ETF_Data", "Sector_Weights", sector, "Equity_%"],
      `EODHD ${label} sector weight`,
      { applicability: ETF_APPLICABILITY.EQUITY }
    )
  ),
  ...[
    ["etfPriceBookRatio", "Price/book", "Price/Book"],
    ["etfPriceSalesRatio", "Price/sales", "Price/Sales"],
    ["etfPriceCashFlowRatio", "Price/cash flow", "Price/Cash Flow"],
    ["etfDividendYieldFactor", "Dividend-yield factor", "Dividend-Yield Factor"],
    ["etfProjectedEarningsGrowth", "Projected earnings growth", "Projected Earnings Growth"],
    ["etfHistoricalEarningsGrowth", "Historical earnings growth", "Historical Earnings Growth"],
    ["etfSalesGrowth", "Sales growth", "Sales Growth"],
    ["etfCashFlowGrowth", "Cash-flow growth", "Cash Flow Growth"],
    ["etfBookValueGrowth", "Book-value growth", "Book Value Growth"],
  ].map(([id, label, key]) => {
    const rankingDirection =
      id === "etfDividendYieldFactor" || id.endsWith("Growth")
        ? R.HIGHER_IS_BETTER
        : R.LOWER_IS_BETTER;
    return fundamentalsNumber(
      id,
      label,
      "Valuation & Growth",
      ["fundamentals", "ETF_Data", "Valuations_Growth", "Valuations_Rates_Portfolio", key],
      `EODHD ${label.toLowerCase()}`,
      { unit: ETF_METRIC_UNITS.MULTIPLE, applicability: ETF_APPLICABILITY.EQUITY, rankingDirection }
    );
  }),
  ...[
    // EODHD keys are camelCase (AGG.US, BND.US, AGG.TO, ZTL.NEO all use "EffectiveDuration";
    // no stored doc has "Effective Duration"), the same keys the screener reads.
    ["etfEffectiveDuration", "Effective duration", "EffectiveDuration", ETF_METRIC_UNITS.RATIO],
    ["etfModifiedDuration", "Modified duration", "ModifiedDuration", ETF_METRIC_UNITS.RATIO],
    ["etfEffectiveMaturity", "Effective maturity", "EffectiveMaturity", ETF_METRIC_UNITS.RATIO],
    ["etfCreditQuality", "Credit quality", "CreditQuality", ETF_METRIC_UNITS.RATIO],
    ["etfCoupon", "Coupon", "Coupon", ETF_METRIC_UNITS.PERCENT],
    ["etfBondPrice", "Bond price", "Price", ETF_METRIC_UNITS.USD],
    ["etfYieldToMaturity", "Yield to maturity", "YieldToMaturity", ETF_METRIC_UNITS.PERCENT],
  ].map(([id, label, key, unit]) => {
    const extra =
      unit === ETF_METRIC_UNITS.PERCENT
        ? {
            unit,
            format: "percent",
            eodhdPercentPoints: true,
            rankingDirection: R.HIGHER_IS_BETTER,
          }
        : { unit };
    return fundamentalsNumber(
      id,
      label,
      "Fixed Income",
      ["fundamentals", "ETF_Data", "Fixed_Income", key, "Fund_%"],
      `EODHD ${label.toLowerCase()}`,
      // EODHD sends 0 where it has no value (CreditQuality is 0 on every doc checked; BND's
      // ModifiedDuration and Coupon are 0), so an exact 0 is read as missing.
      { ...extra, zeroAsMissing: true, applicability: ETF_APPLICABILITY.BOND }
    );
  }),
  buydyMetric(
    "PriceChange1W",
    "1W price change",
    "Performance",
    "Buydy adjusted-close price change over ~1 week",
    { rankingDirection: R.HIGHER_IS_BETTER }
  ),
  buydyMetric("PriceChange1M", "1M price change", "Performance", "Buydy 1M price change", {
    rankingDirection: R.HIGHER_IS_BETTER,
  }),
  buydyMetric("PriceChange3M", "3M price change", "Performance", "Buydy 3M price change", {
    rankingDirection: R.HIGHER_IS_BETTER,
  }),
  buydyMetric("PriceChange6M", "6M price change", "Performance", "Buydy 6M price change", {
    rankingDirection: R.HIGHER_IS_BETTER,
  }),
  buydyMetric("PriceChange9M", "9M price change", "Performance", "Buydy 9M price change", {
    rankingDirection: R.HIGHER_IS_BETTER,
  }),
  buydyMetric("PriceChange1Y", "1Y price change", "Performance", "Buydy 1Y price change", {
    rankingDirection: R.HIGHER_IS_BETTER,
  }),
  buydyMetric(
    "PriceChangeYTD",
    "YTD price change",
    "Performance",
    "Buydy YTD price change (usually null; use EODHD total return YTD)",
    { rankingDirection: R.HIGHER_IS_BETTER }
  ),
  buydyMetric(
    "DrawdownFrom52WHigh",
    "% below 52W high",
    "Technicals",
    "Buydy drawdown from 52W high",
    { rankingDirection: R.LOWER_IS_BETTER }
  ),
  buydyMetric(
    "DistanceFrom50DMA",
    "Distance from 50D MA",
    "Technicals",
    "Buydy distance from 50D MA",
    { rankingDirection: R.HIGHER_IS_BETTER }
  ),
  buydyMetric(
    "DistanceFrom200DMA",
    "Distance from 200D MA",
    "Technicals",
    "Buydy distance from 200D MA",
    { rankingDirection: R.HIGHER_IS_BETTER }
  ),
  buydyMetric(
    "DistanceFrom1WLow",
    "1W min gap",
    "Technicals",
    "Signed distance from prior 1W low",
    {
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  buydyMetric(
    "DistanceFrom1MLow",
    "1M min gap",
    "Technicals",
    "Signed distance from prior 1M low",
    {
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  buydyMetric(
    "DistanceFrom3MLow",
    "3M min gap",
    "Technicals",
    "Signed distance from prior 3M low",
    {
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  buydyMetric(
    "DistanceFrom6MLow",
    "6M min gap",
    "Technicals",
    "Signed distance from prior 6M low",
    {
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  buydyMetric(
    "DistanceFrom9MLow",
    "9M min gap",
    "Technicals",
    "Signed distance from prior 9M low",
    {
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  buydyMetric(
    "DistanceFrom1YLow",
    "1Y min gap",
    "Technicals",
    "Signed distance from prior 1Y low",
    {
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  buydyMetric(
    "etfTop10Weight",
    "Top 10 weight %",
    "Holdings",
    "Buydy sum of top-10 holdings weights",
    {
      format: "percentPoints",
      path: ["metrics", "EtfTop10Weight"],
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
  buydyMetric(
    "etfLargestHoldingWeight",
    "Largest holding %",
    "Holdings",
    "Buydy largest single holding weight",
    {
      format: "percentPoints",
      path: ["metrics", "EtfLargestHoldingWeight"],
      rankingDirection: R.LOWER_IS_BETTER,
    }
  ),
]);

export function getProviderMetricDefinition(metricId) {
  return ETF_PROVIDER_METRIC_DEFINITIONS.find((d) => d.metricId === metricId) || null;
}

export function getProviderMetricBySourceId(sourceMetricId) {
  return ETF_PROVIDER_METRIC_DEFINITIONS.find((d) => d.sourceMetricId === sourceMetricId) || null;
}
