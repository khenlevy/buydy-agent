/**
 * Pure NAV / return / risk math shared by calculators, verification, and scripts.
 * No I/O — safe to import from scanner, API, and audit tools.
 */

export const TRADING_DAYS_PER_YEAR = 252;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const HISTORY_MIN_TRADING_DAYS = Object.freeze({
  ONE_YEAR: 227,
  THREE_YEAR: 680,
  FIVE_YEAR: 1134,
  THIRTY_DAY: 15,
  NINETY_DAY: 45,
});

function toDate(value) {
  if (value instanceof Date) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function sampleStdDev(values) {
  if (!Array.isArray(values) || values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (values.length - 1);
  return variance > 0 ? Math.sqrt(variance) : null;
}

/**
 * @param {Array<{ date: Date|string, adjusted_close: number }>} sortedAsc
 * @returns {number[]}
 */
export function buildDailyReturns(sortedAsc = []) {
  const returns = [];
  for (let i = 1; i < sortedAsc.length; i++) {
    const prev = sortedAsc[i - 1]?.adjusted_close;
    const curr = sortedAsc[i]?.adjusted_close;
    if (!Number.isFinite(prev) || !Number.isFinite(curr) || prev <= 0) continue;
    returns.push(curr / prev - 1);
  }
  return returns;
}

/**
 * @param {Array<{ date: Date|string, adjusted_close: number }>} sortedAsc
 * @param {number} tradingDays
 */
export function totalReturnOverTradingDays(sortedAsc, tradingDays) {
  if (!Array.isArray(sortedAsc) || sortedAsc.length < 2) return null;
  const endIdx = sortedAsc.length - 1;
  const startIdx = Math.max(0, sortedAsc.length - 1 - tradingDays);
  const start = sortedAsc[startIdx]?.adjusted_close;
  const end = sortedAsc[endIdx]?.adjusted_close;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0) return null;
  return end / start - 1;
}

/**
 * @param {number} totalReturn decimal cumulative
 * @param {number} years
 */
export function annualizeCumulativeReturn(totalReturn, years) {
  if (!Number.isFinite(totalReturn) || !Number.isFinite(years) || years <= 0) return null;
  return (1 + totalReturn) ** (1 / years) - 1;
}

/**
 * @param {number[]} dailyReturns
 */
export function annualizedVolatility(dailyReturns) {
  const sd = sampleStdDev(dailyReturns);
  if (sd == null) return null;
  return sd * Math.sqrt(TRADING_DAYS_PER_YEAR);
}

/**
 * @param {number[]} dailyReturns
 * @param {number} [marAnnual=0]
 */
export function downsideDeviationAnnualized(dailyReturns, marAnnual = 0) {
  if (!Array.isArray(dailyReturns) || dailyReturns.length < 2) return null;
  const marDaily = (1 + marAnnual) ** (1 / TRADING_DAYS_PER_YEAR) - 1;
  const downside = dailyReturns.map((r) => Math.min(r - marDaily, 0)).map((x) => x * x);
  const meanSq = downside.reduce((a, b) => a + b, 0) / dailyReturns.length;
  return Math.sqrt(meanSq * TRADING_DAYS_PER_YEAR);
}

/**
 * @param {number[]} dailyReturns
 * @param {number} [riskFreeAnnual=0]
 */
export function sharpeRatioAnnualized(dailyReturns, riskFreeAnnual = 0) {
  if (!Array.isArray(dailyReturns) || dailyReturns.length < 2) return null;
  const rfDaily = riskFreeAnnual / TRADING_DAYS_PER_YEAR;
  const excess = dailyReturns.map((r) => r - rfDaily);
  const meanExcess = excess.reduce((a, b) => a + b, 0) / excess.length;
  const vol = sampleStdDev(dailyReturns);
  if (vol == null || vol <= 1e-12) return null;
  return (meanExcess / vol) * Math.sqrt(TRADING_DAYS_PER_YEAR);
}

/**
 * @param {number[]} dailyReturns
 * @param {number} [marAnnual=0]
 */
export function sortinoRatioAnnualized(dailyReturns, marAnnual = 0) {
  if (!Array.isArray(dailyReturns) || dailyReturns.length < 2) return null;
  const rfDaily = marAnnual / TRADING_DAYS_PER_YEAR;
  const meanExcess = dailyReturns.reduce((acc, r) => acc + (r - rfDaily), 0) / dailyReturns.length;
  const dd = downsideDeviationAnnualized(dailyReturns, marAnnual);
  if (dd == null || dd <= 1e-12) return null;
  return (meanExcess * TRADING_DAYS_PER_YEAR) / dd;
}

/**
 * @param {number[]} dailyReturns full window
 */
export function maximumDrawdown(dailyReturns) {
  if (!Array.isArray(dailyReturns) || dailyReturns.length === 0) return null;

  let wealth = 1;
  let peak = 1;
  let maxDd = 0;

  for (const r of dailyReturns) {
    if (!Number.isFinite(r)) continue;
    wealth *= 1 + r;
    if (wealth > peak) peak = wealth;
    const dd = wealth / peak - 1;
    if (dd < maxDd) maxDd = dd;
  }

  return maxDd === 0 ? 0 : -maxDd;
}

/**
 * @param {Array<{ date: string|Date, adjusted_close?: number, close?: number }>} sortedAsc
 * @param {Array<{ date: string|Date, adjustedClose?: number, close?: number }>} benchmarkAsc
 */
export function alignDailyReturns(sortedAsc, benchmarkAsc) {
  if (!Array.isArray(sortedAsc) || !Array.isArray(benchmarkAsc)) return null;

  const benchByDate = new Map();
  for (const row of benchmarkAsc) {
    const d = toDate(row.date);
    if (!d) continue;
    const key = d.toISOString().slice(0, 10);
    const px = row.adjustedClose ?? row.adjusted_close ?? row.close;
    if (Number.isFinite(px) && px > 0) benchByDate.set(key, px);
  }

  const etfReturns = [];
  const benchReturns = [];
  const dates = [];

  for (let i = 1; i < sortedAsc.length; i++) {
    const d0 = toDate(sortedAsc[i - 1]?.date);
    const d1 = toDate(sortedAsc[i]?.date);
    if (!d0 || !d1) continue;
    const k0 = d0.toISOString().slice(0, 10);
    const k1 = d1.toISOString().slice(0, 10);
    const e0 = sortedAsc[i - 1]?.adjusted_close;
    const e1 = sortedAsc[i]?.adjusted_close;
    const b0 = benchByDate.get(k0);
    const b1 = benchByDate.get(k1);
    if (!Number.isFinite(e0) || !Number.isFinite(e1) || e0 <= 0 || e1 <= 0) continue;
    if (!Number.isFinite(b0) || !Number.isFinite(b1) || b0 <= 0 || b1 <= 0) continue;
    etfReturns.push(e1 / e0 - 1);
    benchReturns.push(b1 / b0 - 1);
    dates.push(k1);
  }

  if (etfReturns.length < 60) return null;
  return { etfReturns, benchReturns, dates };
}

/**
 * @param {number[]} etfReturns
 * @param {number[]} benchReturns
 */
export function regressionBetaAlpha(etfReturns, benchReturns) {
  if (
    !Array.isArray(etfReturns) ||
    !Array.isArray(benchReturns) ||
    etfReturns.length !== benchReturns.length ||
    etfReturns.length < 60
  ) {
    return null;
  }

  const n = etfReturns.length;
  const meanE = etfReturns.reduce((a, b) => a + b, 0) / n;
  const meanB = benchReturns.reduce((a, b) => a + b, 0) / n;

  let cov = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const de = etfReturns[i] - meanE;
    const db = benchReturns[i] - meanB;
    cov += de * db;
    varB += db * db;
  }

  if (varB <= 1e-18) return null;

  const beta = cov / varB;
  const alphaDaily = meanE - beta * meanB;
  const alphaAnnual = alphaDaily * TRADING_DAYS_PER_YEAR;

  return { beta, alphaDaily, alphaAnnual };
}

/**
 * @param {number[]} etfReturns
 * @param {number[]} benchReturns
 */
export function trackingErrorAnnualized(etfReturns, benchReturns) {
  if (
    !Array.isArray(etfReturns) ||
    !Array.isArray(benchReturns) ||
    etfReturns.length !== benchReturns.length ||
    etfReturns.length < 60
  ) {
    return null;
  }
  const active = etfReturns.map((r, i) => r - benchReturns[i]);
  return annualizedVolatility(active);
}

/**
 * @param {Array<{ date: string|Date, adjusted_close: number }>} sortedAsc
 * @param {Array<{ date: string|Date, adjustedClose?: number, close?: number }>} benchmarkAsc
 * @param {number} tradingDays
 */
export function trackingDifferenceOverWindow(sortedAsc, benchmarkAsc, tradingDays) {
  const etfTr = totalReturnOverTradingDays(sortedAsc, tradingDays);
  const benchSorted = benchmarkAsc
    .map((row) => ({
      date: row.date,
      adjusted_close: row.adjustedClose ?? row.adjusted_close ?? row.close,
    }))
    .filter((row) => Number.isFinite(row.adjusted_close) && row.adjusted_close > 0)
    .sort((a, b) => {
      const da = toDate(a.date)?.getTime() ?? 0;
      const db = toDate(b.date)?.getTime() ?? 0;
      return da - db;
    });

  const benchTr = totalReturnOverTradingDays(benchSorted, tradingDays);
  if (etfTr == null || benchTr == null) return null;
  return etfTr - benchTr;
}

export function hasMinTradingDays(sortedAsc, minDays) {
  return Array.isArray(sortedAsc) && sortedAsc.length >= minDays;
}

export function calendarYearsBetween(startDate, endDate) {
  const start = toDate(startDate);
  const end = toDate(endDate);
  if (!start || !end) return null;
  return (end.getTime() - start.getTime()) / (365.25 * MS_PER_DAY);
}

/**
 * @param {Array<{ date?: string, close?: number, adjusted_close?: number, volume?: number }>} history
 * @param {number} tradingDays
 */
export function calculateAverageDailyDollarVolume(history, tradingDays = 90) {
  if (!Array.isArray(history) || history.length === 0) return null;

  const rows = history
    .map((row) => {
      const close = row.adjusted_close ?? row.close;
      const volume = row.volume;
      if (!Number.isFinite(close) || !Number.isFinite(volume) || volume <= 0) return null;
      return close * volume;
    })
    .filter((v) => v != null);

  if (rows.length < HISTORY_MIN_TRADING_DAYS.NINETY_DAY) return null;

  const window = rows.slice(-tradingDays);
  if (window.length < HISTORY_MIN_TRADING_DAYS.NINETY_DAY) return null;

  const sum = window.reduce((acc, v) => acc + v, 0);
  return sum / window.length;
}
