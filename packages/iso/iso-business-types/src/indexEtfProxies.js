/**
 * Index quote metadata + tradeable ETF proxies (key = `tracked_indexes.symbol`, EODHD).
 * Source: `indexQuotesMetadata.json` — includes Google Finance beta URLs (curated; verify in browser).
 * Regenerate: `node scripts/build-index-quotes-metadata.mjs` (merges registry + ETF lists; preserves `yahooSymbol` / `yahooFinanceUrl` you add here).
 */
import raw from './indexQuotesMetadata.json' with { type: 'json' };

/** @type {Record<string, object>} */
const INDEX_QUOTES_METADATA = Object.fromEntries(
  Object.entries(raw).filter(([k]) => typeof k === 'string' && k.includes('.')),
);

const YAHOO_FINANCE_BASE = 'https://finance.yahoo.com';

export function buildEtfYahooQuoteUrl(yahooSymbol) {
  if (!yahooSymbol || typeof yahooSymbol !== 'string') {
    return null;
  }
  return `${YAHOO_FINANCE_BASE}/quote/${encodeURIComponent(yahooSymbol)}`;
}

/**
 * Yahoo quote link for a tracked_indexes document (EODHD `symbol` + stored `yahooSymbol`).
 * Uses indexQuotesMetadata.json: optional full `yahooFinanceUrl`, else curated `yahooSymbol`,
 * else Mongo `yahooSymbol`, then standard /quote/ URL.
 * @param {{ symbol?: string | null, yahooSymbol?: string | null } | null | undefined} doc
 * @returns {{ yahooSymbol: string | null, yahooUrl: string | null }}
 */
export function resolveTrackedIndexYahooQuote(doc) {
  const meta = getIndexQuoteMetadata(doc?.symbol);
  const explicitUrl =
    typeof meta?.yahooFinanceUrl === 'string' &&
    meta.yahooFinanceUrl.trim().length > 0
      ? meta.yahooFinanceUrl.trim()
      : null;
  const curatedSym =
    typeof meta?.yahooSymbol === 'string' && meta.yahooSymbol.length > 0
      ? meta.yahooSymbol
      : null;
  const docSym =
    doc?.yahooSymbol != null && String(doc.yahooSymbol).length > 0
      ? String(doc.yahooSymbol)
      : null;
  const yahooSymbol = curatedSym ?? docSym ?? null;

  if (explicitUrl) {
    return { yahooSymbol, yahooUrl: explicitUrl };
  }
  return {
    yahooSymbol,
    yahooUrl: buildEtfYahooQuoteUrl(yahooSymbol),
  };
}

/**
 * Full metadata block for one tracked index (quotes, geography, ETF rows with URLs).
 * Optional `yahooFinanceUrl` — full Yahoo quote URL when it cannot be derived from `yahooSymbol`.
 * Optional `yahooSymbol` — Yahoo ticker when it differs from tracked_indexes.yahooSymbol.
 * @param {string | null | undefined} sourceSymbol
 * @returns {object | null}
 */
export function getIndexQuoteMetadata(sourceSymbol) {
  const key = sourceSymbol == null ? '' : String(sourceSymbol);
  const row = INDEX_QUOTES_METADATA[key];
  if (!row || typeof row !== 'object') {
    return null;
  }
  return row;
}

/**
 * @param {string | null | undefined} sourceSymbol
 * @returns {Array<{ name: string, symbol: string, yahooSymbol: string, yahooUrl: string | null, googleFinanceUrl: string | null }>}
 */
export function getIndexEtfProxies(sourceSymbol) {
  const meta = getIndexQuoteMetadata(sourceSymbol);
  const entries = meta?.etfProxies;
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }
  return entries.map((e) => {
    const yahooSymbol = e.yahooSymbol || e.symbol;
    return {
      name: e.name,
      symbol: e.symbol,
      yahooSymbol,
      yahooUrl: buildEtfYahooQuoteUrl(yahooSymbol),
      googleFinanceUrl:
        typeof e.googleFinanceUrl === 'string' ? e.googleFinanceUrl : null,
    };
  });
}

/** @deprecated Use getIndexQuoteMetadata; kept for scripts/tests that expect a map of ETF arrays only. */
export function getIndexEtfProxiesMap() {
  return Object.fromEntries(
    Object.entries(INDEX_QUOTES_METADATA).map(([k, v]) => [
      k,
      v.etfProxies || [],
    ]),
  );
}

export function getIndexQuotesMetadataMap() {
  return INDEX_QUOTES_METADATA;
}
