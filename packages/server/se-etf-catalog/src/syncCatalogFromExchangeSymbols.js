import logger from "@buydy/se-logger";
import { ETF_CATALOG_SOURCE, US_ETF_EXCHANGE_CODE } from "./constants.js";
import { buildExchangeGeoFields } from "./exchangeGeoEnrichment.js";
import { dropCrossListedEtfRows, parseUsEtfCatalogFromSymbols } from "./parseUsEtfRows.js";

/**
 * Upsert active US ETF rows from exchange_symbols into etf_catalog.
 * Marks symbols missing from the latest US snapshot inactive (no hard delete).
 *
 * @param {{
 *   ExchangeSymbols: import('mongoose').Model,
 *   EtfCatalog: import('mongoose').Model,
 *   Exchange?: import('mongoose').Model,
 *   log?: (msg: string, level?: string) => void,
 *   exchangeCode?: string,
 *   devModeLimit?: number,
 *   devModeSymbols?: string[],
 *   skipDeactivateWhenLimited?: boolean,
 *   crossListedTickers?: Map<string, string | null>,
 * }} params
 *   crossListedTickers: tickers (-> ISIN) already synced from an earlier exchange of the
 *   same market; rows for the same fund are left out and deactivated here.
 */
export async function syncEtfCatalogFromExchangeSymbols({
  ExchangeSymbols,
  EtfCatalog,
  Exchange,
  log = (msg) => logger.business(msg),
  exchangeCode = US_ETF_EXCHANGE_CODE,
  devModeLimit,
  devModeSymbols,
  skipDeactivateWhenLimited = true,
  crossListedTickers,
}) {
  const usDoc = await ExchangeSymbols.findOne({ exchangeCode })
    .select("exchangeCode symbols fetchedAt")
    .lean();

  if (!usDoc?.symbols?.length) {
    log(`⚠️  ETF catalog sync: no symbols on exchange_symbols.${exchangeCode}`, "warn");
    return {
      success: false,
      exchangeCode,
      catalogRows: 0,
      upserted: 0,
      deactivated: 0,
    };
  }

  let parsed = parseUsEtfCatalogFromSymbols(usDoc.symbols, exchangeCode);
  let crossListed = [];
  if (crossListedTickers) {
    const { kept, dropped } = dropCrossListedEtfRows(parsed, crossListedTickers);
    parsed = kept;
    crossListed = dropped;
    if (dropped.length) {
      log(
        `ETF catalog sync: ${dropped.length} ${exchangeCode} rows already listed on an earlier exchange, left out`
      );
    }
  }

  if (devModeSymbols?.length) {
    const allow = new Set(devModeSymbols.map((s) => s.toUpperCase()));
    parsed = parsed.filter((row) => allow.has(row.symbol.toUpperCase()));
    const missing = devModeSymbols.filter(
      (symbol) => !parsed.some((row) => row.symbol.toUpperCase() === symbol.toUpperCase())
    );
    if (missing.length > 0) {
      log(`🔧 DEV MODE ETF catalog: not in exchange_symbols — ${missing.join(", ")}`, "warn");
    }
  }

  if (devModeLimit && devModeLimit > 0) {
    parsed = parsed.slice(0, devModeLimit);
  }

  const listingExchangeDoc = Exchange
    ? await Exchange.findOne({ code: exchangeCode })
        .select("code Country CountryISO2 CountryISO3 Name")
        .lean()
    : null;
  const now = new Date();
  const activeSymbols = parsed.map((r) => r.symbol);

  let upserted = 0;
  const CHUNK = 100;
  for (let i = 0; i < parsed.length; i += CHUNK) {
    const chunk = parsed.slice(i, i + CHUNK);
    await Promise.all(
      chunk.map(async (row) => {
        const rowGeo = buildExchangeGeoFields(listingExchangeDoc, {
          exchangeMic: row.exchange,
        });
        await EtfCatalog.updateOne(
          { symbol: row.symbol },
          {
            $set: {
              ...row,
              ...rowGeo,
              isActive: true,
              catalogSource: ETF_CATALOG_SOURCE,
              lastSeenAt: now,
              updatedAt: now,
              deactivatedAt: null,
            },
            $setOnInsert: { createdAt: now },
          },
          { upsert: true }
        );
        upserted += 1;
      })
    );
  }

  const devModeLimited = Boolean(
    (devModeLimit && devModeLimit > 0) || (devModeSymbols?.length ?? 0) > 0
  );
  const skipDeactivate = devModeLimited && skipDeactivateWhenLimited;

  let deactivated = 0;
  if (!skipDeactivate) {
    const deactivateResult = await EtfCatalog.updateMany(
      {
        listingExchange: exchangeCode,
        catalogSource: ETF_CATALOG_SOURCE,
        isActive: true,
        symbol: { $nin: activeSymbols },
      },
      { $set: { isActive: false, deactivatedAt: now, updatedAt: now } }
    );
    deactivated = deactivateResult.modifiedCount || 0;
  } else {
    log("🔧 DEV MODE ETF catalog: skipping deactivate pass (partial sync)");
  }

  const summary = {
    success: true,
    exchangeCode,
    exchangeSymbolsFetchedAt: usDoc.fetchedAt || null,
    catalogRows: parsed.length,
    crossListedSkipped: crossListed.length,
    upserted,
    deactivated,
  };

  logger.business("etf-catalog-sync-summary", summary);
  log(
    `ETF catalog sync summary: rows=${summary.catalogRows} upserted=${summary.upserted} deactivated=${summary.deactivated}`
  );

  return summary;
}

/**
 * @param {import('mongoose').Model} EtfCatalog
 * @param {{ activeOnly?: boolean }} [opts]
 */
export async function loadEtfCatalogSymbols(EtfCatalog, opts = {}) {
  const { activeOnly = true } = opts;
  const filter = activeOnly ? { isActive: true } : {};
  const docs = await EtfCatalog.find(filter).select("symbol").lean();
  return docs.map((d) => d.symbol);
}

/**
 * @param {import('mongoose').Model} EtfCatalog
 */
export async function loadActiveEtfCatalogEntries(EtfCatalog) {
  return EtfCatalog.find({ isActive: true })
    .select(
      "symbol ticker name exchange eodhdType currency isin listingExchange fundamentalsSyncStatus fundamentalsSyncAt"
    )
    .lean();
}
