/**
 * EODHD symbol suffix → exchange session catalog for stock heatmap rows.
 * Keys are uppercase suffixes from symbols like AAPL.US → US.
 *
 * Precise hours align with EODHD v2 exchange-details where available.
 * US holidays are bundled via exchangeCode US in resolveSession.
 */

/** @typedef {import('../sessionTypes.js').ExchangeSession} ExchangeSession */

/** @param {string} tz @param {import('../sessionTime.js').SessionTime} open @param {import('../sessionTime.js').SessionTime} close @param {Partial<ExchangeSession>} [extra] */
function session(tz, open, close, extra = {}) {
  return {
    timezone: tz,
    open,
    close,
    workingDays: extra.workingDays ?? [1, 2, 3, 4, 5],
    lunchBreak: extra.lunchBreak ?? null,
    ...(extra.weekdayClose ? { weekdayClose: extra.weekdayClose } : {}),
    exchangeCode: extra.exchangeCode,
    region: REGION_BY_EXCHANGE[extra.exchangeCode] || null,
  };
}

const t = (hour, minute = 0) => ({ hour, minute });

/*
 * Sourced from each exchange's own schedule (checked 2026-12-11):
 * - TSE closes 15:30 since 2024-11-05 (JPX news release 2024-11-05).
 * - SSE/SZSE stocks: 9:30-11:30 and 13:00-15:00, closing call auction 14:57-15:00
 *   (english.sse.com.cn/start/trading/schedule).
 * - SGX securities: 9:00-12:00 and 13:00-17:00 (SGX rulebook, Trading Hours).
 * - TASE: Monday-Friday since 2026-01-05; Mon-Thu 10:00-17:35, Friday end of trading 13:50
 *   for shares (tase.co.il/en/content/about/tradingdays_change).
 * - Euronext Dublin and Lisbon run the shared Euronext cash timetable, 9:00-17:30 CET,
 *   which is 8:00-16:30 on Irish and Portuguese local time (euronext.com trading hours).
 */
const CHINA_LUNCH = Object.freeze({ start: t(11, 30), end: t(13, 0) });
const SGX_LUNCH = Object.freeze({ start: t(12, 0), end: t(13, 0) });
const TASE_FRIDAY = Object.freeze({ 5: t(13, 50) });

/** Display region for the trace. Keyed by exchangeCode, not suffix. */
const REGION_BY_EXCHANGE = Object.freeze({
  US: 'United States',
  LSE: 'United Kingdom',
  IR: 'Ireland',
  PA: 'France',
  AS: 'Netherlands',
  XETRA: 'Germany',
  MI: 'Italy',
  SW: 'Switzerland',
  CO: 'Denmark',
  OL: 'Norway',
  BR: 'Belgium',
  MC: 'Spain',
  ST: 'Sweden',
  HE: 'Finland',
  VI: 'Austria',
  LS: 'Portugal',
  SA: 'Brazil',
  TO: 'Canada',
  AU: 'Australia',
  HK: 'Hong Kong',
  TSE: 'Japan',
  SHG: 'China',
  SHE: 'Shenzhen',
  SGX: 'Singapore',
  NSE: 'India',
  KO: 'South Korea',
  TWSE: 'Taiwan',
  TA: 'Israel',
  JSE: 'South Africa',
  MX: 'Mexico',
  BYBIT: 'Global (Bybit)',
});

/** @type {Record<string, Omit<ExchangeSession, 'holidays'>>} */
const STOCK_EXCHANGE_SESSION_DEFS = Object.freeze({
  US: session('America/New_York', t(9, 30), t(16, 0), { exchangeCode: 'US' }),
  LSE: session('Europe/London', t(8, 0), t(16, 30), { exchangeCode: 'LSE' }),
  LON: session('Europe/London', t(8, 0), t(16, 30), { exchangeCode: 'LSE' }),
  IR: session('Europe/Dublin', t(8, 0), t(16, 30), { exchangeCode: 'IR' }),
  XDUB: session('Europe/Dublin', t(8, 0), t(16, 30), { exchangeCode: 'IR' }),
  PA: session('Europe/Paris', t(9, 0), t(17, 30), { exchangeCode: 'PA' }),
  XPAR: session('Europe/Paris', t(9, 0), t(17, 30), { exchangeCode: 'PA' }),
  AS: session('Europe/Amsterdam', t(9, 0), t(17, 30), { exchangeCode: 'AS' }),
  XAMS: session('Europe/Amsterdam', t(9, 0), t(17, 30), { exchangeCode: 'AS' }),
  XETRA: session('Europe/Berlin', t(9, 0), t(17, 30), {
    exchangeCode: 'XETRA',
  }),
  DE: session('Europe/Berlin', t(9, 0), t(17, 30), { exchangeCode: 'XETRA' }),
  F: session('Europe/Berlin', t(9, 0), t(17, 30), { exchangeCode: 'XETRA' }),
  MI: session('Europe/Rome', t(9, 0), t(17, 30), { exchangeCode: 'MI' }),
  MIL: session('Europe/Rome', t(9, 0), t(17, 30), { exchangeCode: 'MI' }),
  SW: session('Europe/Zurich', t(9, 0), t(17, 30), { exchangeCode: 'SW' }),
  XSWX: session('Europe/Zurich', t(9, 0), t(17, 30), { exchangeCode: 'SW' }),
  CO: session('Europe/Copenhagen', t(9, 0), t(17, 0), { exchangeCode: 'CO' }),
  XCSE: session('Europe/Copenhagen', t(9, 0), t(17, 0), { exchangeCode: 'CO' }),
  OL: session('Europe/Oslo', t(9, 0), t(16, 20), { exchangeCode: 'OL' }),
  XOSL: session('Europe/Oslo', t(9, 0), t(16, 20), { exchangeCode: 'OL' }),
  BR: session('Europe/Brussels', t(9, 0), t(17, 30), { exchangeCode: 'BR' }),
  XBRU: session('Europe/Brussels', t(9, 0), t(17, 30), { exchangeCode: 'BR' }),
  // EODHD's BE is the Berlin exchange, not Belgium (that is BR).
  BE: session('Europe/Berlin', t(9, 0), t(17, 30), { exchangeCode: 'XETRA' }),
  MC: session('Europe/Madrid', t(9, 0), t(17, 30), { exchangeCode: 'MC' }),
  XMAD: session('Europe/Madrid', t(9, 0), t(17, 30), { exchangeCode: 'MC' }),
  ST: session('Europe/Stockholm', t(9, 0), t(17, 30), { exchangeCode: 'ST' }),
  XSTO: session('Europe/Stockholm', t(9, 0), t(17, 30), { exchangeCode: 'ST' }),
  HE: session('Europe/Helsinki', t(10, 0), t(18, 30), { exchangeCode: 'HE' }),
  XHEL: session('Europe/Helsinki', t(10, 0), t(18, 30), { exchangeCode: 'HE' }),
  VI: session('Europe/Vienna', t(9, 0), t(17, 30), { exchangeCode: 'VI' }),
  XWBO: session('Europe/Vienna', t(9, 0), t(17, 30), { exchangeCode: 'VI' }),
  LS: session('Europe/Lisbon', t(8, 0), t(16, 30), { exchangeCode: 'LS' }),
  XLIS: session('Europe/Lisbon', t(8, 0), t(16, 30), { exchangeCode: 'LS' }),
  SA: session('America/Sao_Paulo', t(10, 0), t(17, 0), { exchangeCode: 'SA' }),
  SAO: session('America/Sao_Paulo', t(10, 0), t(17, 0), { exchangeCode: 'SA' }),
  TO: session('America/Toronto', t(9, 30), t(16, 0), { exchangeCode: 'TO' }),
  CN: session('America/Toronto', t(9, 30), t(16, 0), { exchangeCode: 'TO' }),
  AU: session('Australia/Sydney', t(10, 0), t(16, 0), { exchangeCode: 'AU' }),
  AX: session('Australia/Sydney', t(10, 0), t(16, 0), { exchangeCode: 'AU' }),
  ASX: session('Australia/Sydney', t(10, 0), t(16, 0), { exchangeCode: 'AU' }),
  HK: session('Asia/Hong_Kong', t(9, 30), t(16, 0), {
    exchangeCode: 'HK',
    lunchBreak: { start: t(12, 0), end: t(13, 0) },
  }),
  XHKG: session('Asia/Hong_Kong', t(9, 30), t(16, 0), {
    exchangeCode: 'HK',
    lunchBreak: { start: t(12, 0), end: t(13, 0) },
  }),
  TSE: session('Asia/Tokyo', t(9, 0), t(15, 30), {
    exchangeCode: 'TSE',
    lunchBreak: { start: t(11, 30), end: t(12, 30) },
  }),
  T: session('Asia/Tokyo', t(9, 0), t(15, 30), {
    exchangeCode: 'TSE',
    lunchBreak: { start: t(11, 30), end: t(12, 30) },
  }),
  JP: session('Asia/Tokyo', t(9, 0), t(15, 30), {
    exchangeCode: 'TSE',
    lunchBreak: { start: t(11, 30), end: t(12, 30) },
  }),
  SHG: session('Asia/Shanghai', t(9, 30), t(15, 0), {
    exchangeCode: 'SHG',
    lunchBreak: CHINA_LUNCH,
  }),
  SH: session('Asia/Shanghai', t(9, 30), t(15, 0), {
    exchangeCode: 'SHG',
    lunchBreak: CHINA_LUNCH,
  }),
  SS: session('Asia/Shanghai', t(9, 30), t(15, 0), {
    exchangeCode: 'SHG',
    lunchBreak: CHINA_LUNCH,
  }),
  SHE: session('Asia/Shanghai', t(9, 30), t(15, 0), {
    exchangeCode: 'SHE',
    lunchBreak: CHINA_LUNCH,
  }),
  SZ: session('Asia/Shanghai', t(9, 30), t(15, 0), {
    exchangeCode: 'SHG',
    lunchBreak: CHINA_LUNCH,
  }),
  SGX: session('Asia/Singapore', t(9, 0), t(17, 0), {
    exchangeCode: 'SGX',
    lunchBreak: SGX_LUNCH,
  }),
  SI: session('Asia/Singapore', t(9, 0), t(17, 0), {
    exchangeCode: 'SGX',
    lunchBreak: SGX_LUNCH,
  }),
  SG: session('Asia/Singapore', t(9, 0), t(17, 0), {
    exchangeCode: 'SGX',
    lunchBreak: SGX_LUNCH,
  }),
  NSE: session('Asia/Kolkata', t(9, 15), t(15, 30), { exchangeCode: 'NSE' }),
  NS: session('Asia/Kolkata', t(9, 15), t(15, 30), { exchangeCode: 'NSE' }),
  KO: session('Asia/Seoul', t(9, 0), t(15, 30), { exchangeCode: 'KO' }),
  KQ: session('Asia/Seoul', t(9, 0), t(15, 30), { exchangeCode: 'KO' }),
  KS: session('Asia/Seoul', t(9, 0), t(15, 30), { exchangeCode: 'KO' }),
  TWSE: session('Asia/Taipei', t(9, 0), t(13, 30), { exchangeCode: 'TWSE' }),
  TW: session('Asia/Taipei', t(9, 0), t(13, 30), { exchangeCode: 'TWSE' }),
  TWO: session('Asia/Taipei', t(9, 0), t(13, 30), { exchangeCode: 'TWSE' }),
  TA: session('Asia/Jerusalem', t(10, 0), t(17, 35), {
    exchangeCode: 'TA',
    weekdayClose: TASE_FRIDAY,
  }),
  TLV: session('Asia/Jerusalem', t(10, 0), t(17, 35), {
    exchangeCode: 'TA',
    weekdayClose: TASE_FRIDAY,
  }),
  JSE: session('Africa/Johannesburg', t(9, 0), t(17, 0), {
    exchangeCode: 'JSE',
  }),
  JO: session('Africa/Johannesburg', t(9, 0), t(17, 0), {
    exchangeCode: 'JSE',
  }),
  MX: session('America/Mexico_City', t(8, 30), t(15, 0), {
    exchangeCode: 'MX',
  }),
  MXK: session('America/Mexico_City', t(8, 30), t(15, 0), {
    exchangeCode: 'MX',
  }),
  /** Bybit spot / agent global venue — treated as 24/7 for session prompts. */
  BYBIT: session('UTC', t(0, 0), t(23, 59), {
    exchangeCode: 'BYBIT',
    workingDays: [0, 1, 2, 3, 4, 5, 6],
    region: 'Global (Bybit)',
  }),
});

/**
 * @param {string | null | undefined} exchangeSuffix
 * @returns {Omit<ExchangeSession, 'holidays'> | null}
 */
export function lookupStockExchangeSession(exchangeSuffix) {
  if (!exchangeSuffix) return null;
  const key = String(exchangeSuffix).trim().toUpperCase();
  return STOCK_EXCHANGE_SESSION_DEFS[key] ?? null;
}

/**
 * Opening wave for a listing suffix. Australia, Tokyo, and Seoul share one wave.
 * Other catalog timezones stay null.
 *
 * @param {string} exchangeSuffix
 * @returns {'OCEANIA_ASIA'|'EUROPE'|'AMERICAS'|null}
 */
export function openingWaveForExchange(exchangeSuffix) {
  const timezone = String(
    lookupStockExchangeSession(exchangeSuffix)?.timezone || '',
  );
  if (
    timezone.startsWith('Australia/') ||
    timezone === 'Asia/Tokyo' ||
    timezone === 'Asia/Seoul'
  ) {
    return 'OCEANIA_ASIA';
  }
  if (timezone.startsWith('Europe/')) return 'EUROPE';
  if (timezone.startsWith('America/')) return 'AMERICAS';
  return null;
}

/**
 * Closed-market walk order. Australia, then Japan, then Korea, then Europe, then the Americas.
 * Bybit and catalogs outside those waves stay out.
 *
 * @param {string} exchangeSuffix
 * @returns {0|1|2|3|4|null}
 */
export function openingSequenceRank(exchangeSuffix) {
  const key = String(exchangeSuffix || '')
    .trim()
    .toUpperCase();
  if (!key || key === 'BYBIT') return null;
  const timezone = String(lookupStockExchangeSession(key)?.timezone || '');
  if (timezone.startsWith('Australia/')) return 0;
  if (timezone === 'Asia/Tokyo') return 1;
  if (timezone === 'Asia/Seoul') return 2;
  if (timezone.startsWith('Europe/')) return 3;
  if (timezone.startsWith('America/')) return 4;
  return null;
}

export { STOCK_EXCHANGE_SESSION_DEFS };
