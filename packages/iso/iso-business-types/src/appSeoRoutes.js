/**
 * Search indexing policy for the dashboard host (app.buydy.co). One source for:
 * - the web client (`DashboardSeoHead`: robots + canonical after client navigation),
 * - the API (server-rendered SEO head/body fragments and the app sitemap),
 * - tests that pin the container nginx SSI locations and robots.txt to this policy.
 *
 * Indexed: ticker pages, ETF pages, sector and industry heatmap snapshots, and the base
 * screens in their default state. Noindex: any of those with a query string (filter and
 * sort states), sparse tickers (decided by data on the server), and every other route.
 */
import { metrics } from './metrics.js';

export const APP_SEO_KIND = Object.freeze({
  STOCK: 'stock',
  ETF: 'etf',
  HEATMAP_GROUP: 'heatmapGroup',
  BASE: 'base',
  PRIVATE: 'private',
});

export const APP_SEO_ROBOTS = Object.freeze({
  INDEX: 'index, follow',
  NOINDEX_FOLLOW: 'noindex, follow',
  NOINDEX_NOFOLLOW: 'noindex, nofollow',
});

/**
 * Base screens indexed in their default state. A query string on any of them is a
 * filter or sort state: noindex, follow, canonical to the bare path.
 */
export const APP_SEO_BASE_PAGES = Object.freeze({
  '/': Object.freeze({
    title: 'Buydy: free stock heat maps, ETF screener and global indexes',
    description:
      'Open the live Buydy workspace without an account: sector and industry percentile heat maps, an ETF screener, and global index monitoring.',
    h1: 'Buydy research workspace',
    intro:
      'Rank stocks against their sector and industry peers, screen ETFs by cost, yield and risk, and follow global indexes. Every value is a peer percentile computed from source filings; when the data is not there, the cell stays blank.',
  }),
  '/heatmap': Object.freeze({
    title: 'Stock heat map by sector and industry percentiles | Buydy',
    description:
      'Live stock heat map that ranks companies against sector and industry peers on valuation, dividends, debt, margins and price momentum.',
    h1: 'Stock heat map: sector and industry percentiles',
    intro:
      'Each cell is a peer percentile, never a raw value, so a P/E or a dividend yield reads the same way in every sector. Pick a sector or industry to compare companies side by side.',
  }),
  '/etf-screener': Object.freeze({
    title: 'ETF screener: cost, yield, returns and risk | Buydy',
    description:
      'Screen US-listed ETFs by expense ratio, dividend yield, returns, volatility and holdings concentration, with peer percentiles for every fund.',
    h1: 'ETF screener',
    intro:
      'Filter and rank US-listed ETFs by cost, income, performance and risk. Each fund is also ranked against its sector or theme peers.',
  }),
  '/etf-heatmap': Object.freeze({
    title: 'ETF heat map by peer percentiles | Buydy',
    description:
      'See how US-listed ETFs rank against their sector and theme peers on cost, yield, returns and risk in one live heat map.',
    h1: 'ETF heat map',
    intro:
      'Every ETF is ranked against funds with the same sector or theme exposure, so you can spot the cheapest, highest-yielding or least volatile fund in each group.',
  }),
  '/indexes': Object.freeze({
    title: 'Global stock indexes monitor | Buydy',
    description:
      'Follow global stock market indexes in one live view, with ETF proxies and recent moves for each market.',
    h1: 'Global indexes',
    intro:
      'Track the major stock market indexes worldwide and the ETFs that follow them.',
  }),
});

/**
 * Account, auth, billing and admin screens: noindex, nofollow, and `Disallow` in robots.txt.
 * Prefixes end with `/` when they cover a subtree; others match the path and its subtree.
 */
export const APP_SEO_DISALLOWED_PATHS = Object.freeze([
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/upgrade',
  '/members',
  '/subscribe',
  '/billing/',
  '/email/',
  '/notifications',
  '/jobs',
  '/eodhd-usage',
  '/usage',
  '/model-scores',
  '/users',
]);

/** Ticker in a stock URL: EODHD code with exchange suffix, e.g. AAPL.US, BRK-B.US, 7203.TSE. */
const STOCK_PATH = /^\/stock\/([A-Za-z0-9][A-Za-z0-9.-]{0,24})\/?$/;
/** US-listed ETF ticker without the `.US` suffix, e.g. SCHD. */
const ETF_PATH = /^\/etf\/([A-Za-z0-9][A-Za-z0-9.-]{0,11})\/?$/;
/** Sector or industry slug, e.g. technology, semiconductors, software-application. */
const HEATMAP_GROUP_PATH = /^\/heatmaps\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/;

/** Path prefix of each indexable data route (for links and sitemaps). */
export const APP_SEO_ROUTE_PREFIX = Object.freeze({
  [APP_SEO_KIND.STOCK]: '/stock/',
  [APP_SEO_KIND.ETF]: '/etf/',
  [APP_SEO_KIND.HEATMAP_GROUP]: '/heatmaps/',
});

/**
 * "Consumer Cyclical" -> "consumer-cyclical", "Software - Application" -> "software-application".
 * @param {unknown} name
 * @returns {string}
 */
export function slugifyHeatmapGroupName(name) {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** @param {string} symbol e.g. "aapl.us" */
export function appStockPath(symbol) {
  return `${APP_SEO_ROUTE_PREFIX[APP_SEO_KIND.STOCK]}${String(symbol || '').toUpperCase()}`;
}

/** @param {string} ticker e.g. "SCHD" or "SCHD.US" */
export function appEtfPath(ticker) {
  const t = String(ticker || '')
    .toUpperCase()
    .replace(/\.US$/, '');
  return `${APP_SEO_ROUTE_PREFIX[APP_SEO_KIND.ETF]}${t}`;
}

/** @param {string} groupName sector or industry name */
export function appHeatmapGroupPath(groupName) {
  return `${APP_SEO_ROUTE_PREFIX[APP_SEO_KIND.HEATMAP_GROUP]}${slugifyHeatmapGroupName(groupName)}`;
}

function normalizePathname(pathname) {
  const path =
    String(pathname || '/')
      .split('#')[0]
      .split('?')[0] || '/';
  return path.length > 1 ? path.replace(/\/+$/, '') || '/' : '/';
}

function isDisallowedPath(path) {
  return APP_SEO_DISALLOWED_PATHS.some((p) =>
    p.endsWith('/')
      ? path.startsWith(p)
      : path === p || path.startsWith(`${p}/`),
  );
}

/**
 * @typedef {object} AppSeoRoute
 * @property {string} kind one of APP_SEO_KIND
 * @property {string} canonicalPath path Google should index for this URL
 * @property {string} robots meta robots content before data checks
 * @property {boolean} hasQuery the URL carries a query string (filter or sort state)
 * @property {boolean} dataDecidesIndexing the server may still downgrade to noindex (sparse data)
 * @property {string|null} param symbol (STOCK, upper case), ticker (ETF, no suffix) or slug (HEATMAP_GROUP)
 */

/**
 * @param {string} pathname e.g. `/stock/AAPL.US`
 * @param {string} [search] e.g. `?sort=desc` (empty or `?` alone means no query)
 * @returns {AppSeoRoute}
 */
export function classifyAppSeoPath(pathname, search = '') {
  const path = normalizePathname(pathname);
  const hasQuery = String(search || '').replace(/^\?/, '').length > 0;
  const indexedRobots = hasQuery
    ? APP_SEO_ROBOTS.NOINDEX_FOLLOW
    : APP_SEO_ROBOTS.INDEX;

  const stock = STOCK_PATH.exec(path);
  if (stock) {
    const symbol = stock[1].toUpperCase();
    return {
      kind: APP_SEO_KIND.STOCK,
      canonicalPath: appStockPath(symbol),
      robots: indexedRobots,
      hasQuery,
      dataDecidesIndexing: !hasQuery,
      param: symbol,
    };
  }
  const etf = ETF_PATH.exec(path);
  if (etf) {
    const ticker = etf[1].toUpperCase().replace(/\.US$/, '');
    return {
      kind: APP_SEO_KIND.ETF,
      canonicalPath: appEtfPath(ticker),
      robots: indexedRobots,
      hasQuery,
      dataDecidesIndexing: !hasQuery,
      param: ticker,
    };
  }
  const group = HEATMAP_GROUP_PATH.exec(path);
  if (group) {
    return {
      kind: APP_SEO_KIND.HEATMAP_GROUP,
      canonicalPath: `${APP_SEO_ROUTE_PREFIX[APP_SEO_KIND.HEATMAP_GROUP]}${group[1]}`,
      robots: indexedRobots,
      hasQuery,
      dataDecidesIndexing: !hasQuery,
      param: group[1],
    };
  }
  if (Object.prototype.hasOwnProperty.call(APP_SEO_BASE_PAGES, path)) {
    return {
      kind: APP_SEO_KIND.BASE,
      canonicalPath: path,
      robots: indexedRobots,
      hasQuery,
      dataDecidesIndexing: false,
      param: null,
    };
  }
  return {
    kind: APP_SEO_KIND.PRIVATE,
    canonicalPath: isDisallowedPath(path) ? '/' : path,
    robots: APP_SEO_ROBOTS.NOINDEX_NOFOLLOW,
    hasQuery,
    dataDecidesIndexing: false,
    param: null,
  };
}

/** True for kinds whose robots and canonical the server renders (ticker, ETF, heatmap, base). */
export function isAppSeoServerRenderedKind(kind) {
  return kind !== APP_SEO_KIND.PRIVATE;
}

/**
 * A ticker page is indexed only with this many enabled metrics ranked against its sector.
 * Below it the page is sparse (micro caps, foreign listings without filings): noindex,
 * the same "blank over estimate" rule the product uses for values.
 */
export const APP_SEO_STOCK_MIN_SECTOR_PERCENTILES = 30;

/** An ETF page is indexed only with a peer group and this many ranked default metrics. */
export const APP_SEO_ETF_MIN_RANKED_METRICS = 4;

/** A heatmap snapshot is indexed only with this many ranked companies in the group. */
export const APP_SEO_HEATMAP_MIN_COMPANIES = 5;

/** dbField paths of the enabled metrics: the set a stock's sector percentiles are counted on. */
export const APP_SEO_STOCK_PERCENTILE_FIELDS = Object.freeze(
  metrics.filter((m) => m.enabled).map((m) => m.dbField),
);

function readPath(obj, dotPath) {
  let current = obj;
  for (const part of dotPath.split('.')) {
    if (current == null || typeof current !== 'object') return undefined;
    current = current[part];
  }
  return current;
}

/**
 * Number of enabled metrics with a finite sector percentile.
 * @param {Record<string, unknown>|null|undefined} sectorPercentiles `metrics.percentiles.sector`
 */
export function countStockSectorPercentiles(sectorPercentiles) {
  if (!sectorPercentiles || typeof sectorPercentiles !== 'object') return 0;
  let count = 0;
  for (const field of APP_SEO_STOCK_PERCENTILE_FIELDS) {
    const v = readPath(sectorPercentiles, field);
    if (typeof v === 'number' && Number.isFinite(v)) count += 1;
  }
  return count;
}

/**
 * @param {{ sector?: string|null, sectorPercentiles?: Record<string, unknown>|null }} input
 */
export function isStockSeoIndexable({ sector, sectorPercentiles }) {
  const hasSector =
    typeof sector === 'string' && sector.trim() !== '' && sector !== 'Unknown';
  return (
    hasSector &&
    countStockSectorPercentiles(sectorPercentiles) >=
      APP_SEO_STOCK_MIN_SECTOR_PERCENTILES
  );
}
