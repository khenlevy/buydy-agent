/**
 * Fixture documents for ETF metric bank unit tests.
 */

export const equityEtfFundamentals = {
  symbol: "SPY.US",
  instrumentType: "etf",
  universe: "etf_us_listed_eodhd",
  fundamentals: {
    General: {
      Category: "Large Blend",
      Name: "SPDR S&P 500 ETF Trust",
    },
    ETF_Data: {
      // EODHD sends expense ratio and turnover as fractions (0.000945 = 0.0945%).
      NetExpenseRatio: 0.000945,
      TotalAssets: 500_000_000_000,
      AnnualHoldingsTurnover: 0.035,
      Inception_Date: "1993-01-29",
      Yield: 1.25,
      Holdings_Count: 503,
      Top_10_Holdings: {
        AAPL: { "Assets_%": 7.1 },
        MSFT: { "Assets_%": 6.8 },
        NVDA: { "Assets_%": 6.2 },
        AMZN: { "Assets_%": 3.5 },
        GOOGL: { "Assets_%": 2.1 },
        META: { "Assets_%": 2.0 },
        BRK: { "Assets_%": 1.7 },
        AVGO: { "Assets_%": 1.5 },
        TSLA: { "Assets_%": 1.4 },
        JPM: { "Assets_%": 1.3 },
      },
      Asset_Allocation: {
        "Stock US": { "Net_Assets_%": 99.5 },
        Bond: { "Net_Assets_%": 0.2 },
        Cash: { "Net_Assets_%": 0.3 },
      },
      Performance: {
        Returns_1Y: 22.5,
        "1y_Volatility": 14.2,
      },
    },
    Technicals: {
      Beta: 1.0,
    },
  },
};

export const bondEtfFundamentals = {
  symbol: "AGG.US",
  instrumentType: "etf",
  universe: "etf_us_listed_eodhd",
  fundamentals: {
    General: {
      Category: "Intermediate Core Bond",
      Name: "iShares Core U.S. Aggregate Bond ETF",
    },
    ETF_Data: {
      NetExpenseRatio: 0.0003,
      TotalAssets: 120_000_000_000,
      AnnualHoldingsTurnover: 0.25,
      Inception_Date: "2003-09-26",
      Index_Name: "Bloomberg U.S. Aggregate Bond Index",
      Asset_Allocation: {
        Bond: { "Net_Assets_%": 98.5 },
        Cash: { "Net_Assets_%": 1.5 },
      },
      Fixed_Income: {
        "Yield to Maturity": { "Fund_%": 4.8 },
        "Effective Duration": { "Fund_%": 6.1 },
      },
    },
  },
};

export const youngEtfFundamentals = {
  symbol: "NEW.US",
  instrumentType: "etf",
  universe: "etf_us_listed_eodhd",
  fundamentals: {
    General: { Category: "Large Blend", Name: "New ETF" },
    ETF_Data: {
      NetExpenseRatio: 0.002,
      TotalAssets: 50_000_000,
      Inception_Date: "2025-11-01",
    },
  },
};

export const missingInputEtfFundamentals = {
  symbol: "EMPTY.US",
  instrumentType: "etf",
  universe: "etf_us_listed_eodhd",
  fundamentals: {
    General: { Category: "Miscellaneous", Name: "Empty ETF" },
    ETF_Data: {},
  },
};

export const malformedProviderFundamentals = {
  symbol: "BAD.US",
  instrumentType: "etf",
  universe: "etf_us_listed_eodhd",
  fundamentals: {
    General: { Category: "Large Blend", Name: "Bad Data ETF" },
    ETF_Data: {
      NetExpenseRatio: "N/A",
      TotalAssets: "-",
      AnnualHoldingsTurnover: 0,
      Inception_Date: "not-a-date",
    },
  },
};

export function buildPriceHistory(days = 90, baseClose = 100, baseVolume = 1_000_000) {
  const rows = [];
  const start = new Date("2025-01-01T00:00:00.000Z");
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
    rows.push({
      date: d.toISOString().slice(0, 10),
      close: baseClose + i * 0.1,
      adjusted_close: baseClose + i * 0.1,
      volume: baseVolume + i * 1000,
    });
  }
  return rows;
}

/** Monotonic rise then ~20% drawdown — enough for 5Y max-drawdown / Calmar tests. */
export function buildPriceHistoryWithDrawdown(days = 1300, baseClose = 100, baseVolume = 1_000_000) {
  const rows = [];
  const start = new Date("2020-01-01T00:00:00.000Z");
  const peakDay = Math.floor(days * 0.45);
  const troughDay = Math.floor(days * 0.55);
  let peakClose = baseClose;
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 24 * 60 * 60 * 1000);
    let close = baseClose;
    if (i <= peakDay) {
      close = baseClose + i * 0.15;
      peakClose = close;
    } else if (i <= troughDay) {
      const progress = (i - peakDay) / Math.max(troughDay - peakDay, 1);
      close = peakClose * (1 - 0.22 * progress);
    } else {
      close = peakClose * 0.78 + (i - troughDay) * 0.03;
    }
    rows.push({
      date: d.toISOString().slice(0, 10),
      close,
      adjusted_close: close,
      volume: baseVolume,
    });
  }
  return rows;
}

export const equityMetricsDoc = {
  symbol: "SPY.US",
  metrics: {
    PriceChange1M: 0.03,
    EtfTop10Weight: 33.6,
  },
};
