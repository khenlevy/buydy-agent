/**
 * Buydy market reads the trader needs beyond the research tools: the opportunity index, stored
 * dossier lines, the headline index touch, seat readings, and snapshot composites.
 *
 * Only the stocks API opens this over the product database. The local agent never reads product
 * Mongo: it calls the same reads over HTTP (`createApiDataProvider` → `/api/v1/agent/v1/market`).
 * Both sides return the same shapes, so the agent code has one reader contract.
 */
import { loadSeatLiquidityBySymbol } from "../decisions/seatLiquidity.js";
import { readShadowComposites } from "../shadow/compositeShadow.js";
import { readShockWatchRows } from "./shockWatch.js";

export const AGENT_OPPORTUNITY_INDEX = "agent_opportunity_index";
export const TRACKED_INDEXES = "tracked_indexes";
/** Most fund rows one exchange offers the trader. */
export const INDEX_ETF_LIMIT = 5;
/** Request caps the API enforces. */
export const MARKET_READ_MAX_SYMBOLS = 200;
export const MARKET_READ_MAX_EXCHANGES = 24;

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

/** Unique upper-case strings, at most `max`. */
export function cleanMarketKeys(values, max) {
  return [...new Set((Array.isArray(values) ? values : []).map(upper).filter(Boolean))].slice(
    0,
    max
  );
}

/** A copy without Mongo's `_id`, so the API answers plain JSON. */
function withoutMongoId(doc) {
  const out = { ...doc };
  delete out._id;
  return out;
}

/**
 * @param {{ collection: Function }} db the product database
 */
export function createDbMarketReader(db) {
  if (!db || typeof db.collection !== "function") {
    throw new Error("createDbMarketReader requires a database");
  }
  return {
    kind: "db",
    /**
     * Main-listing stock rows on these exchanges, plus each exchange's eligible buyback ETFs.
     * A duplicate listing of a multi-listed company stays out. Docs written before the
     * flag have none and stay in.
     */
    async readOpportunityIndex(exchanges) {
      const keys = cleanMarketKeys(exchanges, MARKET_READ_MAX_EXCHANGES);
      if (!keys.length) return [];
      const col = db.collection(AGENT_OPPORTUNITY_INDEX);
      const stocks = await col
        .find({
          assetType: "STOCK",
          exchange: { $in: keys },
          isPrimaryListing: { $ne: false },
        })
        .toArray();
      const etfs = await col
        .find({
          assetType: "ETF",
          archetype: "BUYBACK_ETF_DISLOCATION",
          buyBarEligible: true,
          exchange: { $in: keys },
        })
        .sort({ rankScore: -1 })
        .limit(INDEX_ETF_LIMIT)
        .toArray();
      return [...(Array.isArray(stocks) ? stocks : []), ...(Array.isArray(etfs) ? etfs : [])].map(
        withoutMongoId
      );
    },
    /** Stored dossier lines for one symbol, [] without a row. */
    async readDossierLines(symbol) {
      const key = upper(symbol);
      if (!key) return [];
      const doc = await db
        .collection(AGENT_OPPORTUNITY_INDEX)
        .findOne({ symbol: key }, { projection: { dossierLines: 1 } });
      return Array.isArray(doc?.dossierLines) ? doc.dossierLines : [];
    },
    /** The stored touch of one tracked index, or null. */
    async readIndexTouched(symbol) {
      const key = String(symbol || "").trim();
      if (!key) return null;
      const stored = await db
        .collection(TRACKED_INDEXES)
        .findOne({ symbol: key }, { projection: { symbol: 1, touched: 1 } });
      return stored ? { symbol: stored.symbol || key, touched: stored.touched || null } : null;
    },
    /** ADV, USD cap, USD price, and current readings for seated names. */
    async readSeatReadings(symbols, { etfLabels = {} } = {}) {
      return loadSeatLiquidityBySymbol(db, cleanMarketKeys(symbols, MARKET_READ_MAX_SYMBOLS), {
        etfLabels,
      });
    },
    /** Stored numbers of near-bar names on these exchanges, for the agent's price-shock scan. */
    async readShockWatch(exchanges) {
      return readShockWatchRows(db, cleanMarketKeys(exchanges, MARKET_READ_MAX_EXCHANGES));
    },
    /** Latest snapshot composite per symbol, as a plain object (null per miss). */
    async readShadowComposites(symbols) {
      const map = await readShadowComposites(db, cleanMarketKeys(symbols, MARKET_READ_MAX_SYMBOLS));
      return Object.fromEntries(map);
    },
  };
}
