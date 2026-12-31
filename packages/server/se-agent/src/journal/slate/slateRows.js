import { BUY_QUALITY_CASH_IDS } from "../../decisions/buyQualityBar.js";
import { PRICE_LINKED_FRESHNESS_MS } from "../../research/readingFreshness.js";
import { isBriefingSignKey } from "../../research/researchCase.js";
import { toIsoTime } from "../../shared/isoTime.js";
import { finiteReading } from "../../shared/numbers.js";
import { upperSymbol } from "../../shared/upperSymbol.js";
import { isStockSignKey } from "./slateSignIds.js";

/** Seats per pool when the caller passes none. The trader passes its strategy settings. */
export const POOL_SIZE = 8;

/**
 * Seats for one pool: `seats.stock` / `seats.etf` when given and positive, else {@link POOL_SIZE}.
 *
 * @param {"stock"|"etf"} pool
 * @param {{ stock?: number, etf?: number }|null|undefined} seats
 */
export function seatLimit(pool, seats) {
  const n = Number(seats?.[pool]);
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : POOL_SIZE;
}
const MAX_SIGNS = 40;
const PINNED_SIGN_IDS = Object.freeze(["ValuationDCF_Upside", ...BUY_QUALITY_CASH_IDS]);
const REMOVED_STATUSES = new Set(["INVALIDATED", "CLOSED", "REJECTED"]);
const FILING_STATES = new Set(["reachable", "unreachable", "none"]);
const STORED_DCF_QUALITIES = new Set(["HIGH", "LOW"]);
const PEER_PREFIXES = Object.freeze(["universe:", "sector:", "industry:", "label:"]);
const RESEARCH_STATUSES = new Set(["OPEN", "QUALIFIED", "DEFERRED"]);

/**
 * A seat whose research finished QUALIFIED. A seat placed at the deep dive (case still OPEN)
 * or from a DEFERRED close holds its rank but is not bought until research qualifies it.
 * A row from before research status was stored counts as confirmed.
 */
export function isConfirmedSeat(row) {
  const status = row?.researchStatus;
  return status == null || status === "QUALIFIED";
}

/**
 * Stock seats still waiting for a finished verdict. Research takes these before a new name:
 * the walk only lists the current screen, so a seat that left it was never finished
 * (4BY.F sat deferred from 2026-12-18 to 12-31).
 *
 * @param {Array<object>} rows
 */
export function provisionalSeatSymbols(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row?.symbol && row.type !== "etf" && !isConfirmedSeat(row))
    .map((row) => symbolOf(row));
}

/**
 * Symbols of confirmed seats: the names research skips. A provisional seat stays open to
 * research so its case can finish.
 *
 * @param {Array<object>} rows
 */
export function confirmedSeatSymbols(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row?.symbol && isConfirmedSeat(row))
    .map((row) => symbolOf(row))
    .filter(Boolean);
}

function researchStatusOf(row) {
  const status = String(row?.researchStatus || "").toUpperCase();
  return RESEARCH_STATUSES.has(status) ? status : null;
}

/** Upper-cased symbol of a row or a bare symbol string. */
export function symbolOf(row) {
  if (typeof row === "string") return upperSymbol(row);
  return upperSymbol(row?.symbol || row?.buydySymbol);
}

/** Stored DCF upside: the row's own number unless it is a bare 0 and the signs carry one. */
export function upsideOf(row) {
  const fromSigns = finiteReading(row?.signs?.ValuationDCF_Upside);
  const direct = finiteReading(row?.upsidePct);
  if (direct != null && (direct !== 0 || fromSigns == null)) return direct;
  return fromSigns ?? direct;
}

export function opportunityType(row) {
  return row?.type === "etf" ? "etf" : "stock";
}

/** A sector, industry, or ETF label percentile key. */
export function isPeerSignKey(id) {
  return PEER_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/** An incoming status that takes a name off the board. */
export function isRemovedStatus(row) {
  return REMOVED_STATUSES.has(String(row?.status || "").toUpperCase());
}

function signKeyOk(key) {
  return (
    /^[A-Za-z][A-Za-z0-9_]*$/.test(key) ||
    /^(universe|sector|industry|label):[A-Za-z][A-Za-z0-9_]*$/.test(key)
  );
}

/** Peer ranks first, then briefing raws. A universe rank sits beside the sector rank. */
function signRank(key) {
  if (key.startsWith("universe:")) return 0;
  if (key.startsWith("sector:")) return 1;
  if (key.startsWith("industry:")) return 2;
  if (key.startsWith("label:")) return 3;
  if (isBriefingSignKey(key)) return 4;
  return 5;
}

/**
 * Finite readings only: buy-bar ids first, then (for a stock) every stored {@link isStockSignKey}
 * reading, then peer ranks and the rest until MAX_SIGNS. Stock ids are never cut by the cap, so
 * two stocks always carry the same core readings when the data has them.
 */
function compactSigns(row, type) {
  const source = row?.signs && typeof row.signs === "object" ? row.signs : {};
  const byKey = new Map();
  for (const [key, value] of Object.entries(source)) {
    if (!signKeyOk(key)) continue;
    const n = finiteReading(value);
    if (n != null) byKey.set(key, n);
  }
  const pinned = PINNED_SIGN_IDS.filter((key) => byKey.has(key)).map((key) => [
    key,
    byKey.get(key),
  ]);
  const unpinned = [...byKey.entries()].filter(([key]) => !PINNED_SIGN_IDS.includes(key));
  const byRank = (a, b) => signRank(a[0]) - signRank(b[0]) || a[0].localeCompare(b[0]);
  const core = type === "stock" ? unpinned.filter(([key]) => isStockSignKey(key)) : [];
  const rest = unpinned.filter((entry) => !core.includes(entry)).sort(byRank);
  const signs = {};
  for (const [key, n] of [...pinned, ...core.sort(byRank)]) signs[key] = n;
  for (const [key, n] of rest) {
    if (Object.keys(signs).length >= MAX_SIGNS) break;
    signs[key] = n;
  }
  const upside = upsideOf(row);
  if (upside != null && signs.ValuationDCF_Upside == null) signs.ValuationDCF_Upside = upside;
  return signs;
}

function dcfQualityOf(row, type) {
  if (type !== "stock") return null;
  return STORED_DCF_QUALITIES.has(row.dcfQuality) ? row.dcfQuality : "N/A";
}

function textOrNull(value) {
  return value ? String(value) : null;
}

/** Seat-gate facts. Absent means the row has not been looked up yet. */
function liquidityFields(row) {
  if (row?.liquidityStamped !== true) return {};
  return {
    liquidityStamped: true,
    averageDailyDollarVolume20Usd: finiteReading(row.averageDailyDollarVolume20Usd),
    marketCapUsd: finiteReading(row.marketCapUsd),
    priceUsd: finiteReading(row.priceUsd),
  };
}

function sharedRoundsOf(row) {
  if (row?.sharedRounds == null || row.sharedRounds === "") return null;
  const n = Number(row.sharedRounds);
  return Number.isFinite(n) ? n : null;
}

/** ETF label and duel vector for a fund; sector and industry for a stock. */
function groupFields(row, type) {
  const etf = type === "etf";
  return {
    etfLabel: etf ? textOrNull(row.etfLabel) : null,
    etfDuelVector: etf && Array.isArray(row.etfDuelVector) ? row.etfDuelVector : null,
    dcfReason: textOrNull(row.dcfReason),
    sector: etf ? null : textOrNull(row.sector),
    industry: etf ? null : textOrNull(row.industry),
  };
}

/** Stored slate row shape. Returns null when the row has no symbol. */
export function normalizeRow(row, nowIso) {
  const symbol = symbolOf(row);
  if (!symbol) return null;
  const type = opportunityType(row);
  const stock = type === "stock";
  return {
    symbol,
    type,
    oneLiner: String(row.oneLiner || "")
      .trim()
      .slice(0, 160),
    dcfQuality: dcfQualityOf(row, type),
    upsidePct: stock ? upsideOf(row) : null,
    filing: FILING_STATES.has(row.filing) ? row.filing : null,
    ...groupFields(row, type),
    signs: compactSigns(row, type),
    ...(researchStatusOf(row) ? { researchStatus: researchStatusOf(row) } : {}),
    ...liquidityFields(row),
    ...(sharedRoundsOf(row) == null ? {} : { sharedRounds: sharedRoundsOf(row) }),
    conviction: null,
    metricsAsOf: toIsoTime(row.metricsAsOf),
    priceObservedAt: toIsoTime(row.priceObservedAt),
    cashQuality: row.cashQuality && typeof row.cashQuality === "object" ? row.cashQuality : null,
    updatedAt: row.updatedAt || nowIso,
    score: Number.isFinite(Number(row.score)) ? Number(row.score) : null,
    reason: typeof row.reason === "string" ? row.reason : "",
    compared: Array.isArray(row.compared) ? row.compared : null,
  };
}

/** A re-read keeps readings the seat already had when the new pass did not return them. */
export function withKeptSigns(prior, normalized) {
  if (!prior) return normalized;
  const keepLiquidity = normalized.liquidityStamped !== true && prior.liquidityStamped === true;
  const merged = normalizeRow(
    {
      ...normalized,
      signs: { ...(prior.signs || {}), ...(normalized.signs || {}) },
      upsidePct: normalized.upsidePct ?? prior.upsidePct ?? null,
      metricsAsOf: normalized.metricsAsOf || prior.metricsAsOf || null,
      priceObservedAt: normalized.priceObservedAt || prior.priceObservedAt || null,
      cashQuality: normalized.cashQuality || prior.cashQuality || null,
      sharedRounds: normalized.sharedRounds ?? prior.sharedRounds ?? null,
      researchStatus: normalized.researchStatus ?? prior.researchStatus ?? null,
      ...(keepLiquidity
        ? {
            liquidityStamped: true,
            averageDailyDollarVolume20Usd: prior.averageDailyDollarVolume20Usd,
            marketCapUsd: prior.marketCapUsd,
            priceUsd: prior.priceUsd,
          }
        : {}),
    },
    normalized.updatedAt || new Date().toISOString()
  );
  return merged || normalized;
}

/** Valuation fields that travel with a seat's signs, so a refresh never mixes two days. */
const REFRESHED_FIELDS = Object.freeze([
  "dcfQuality",
  "dcfReason",
  "upsidePct",
  "cashQuality",
  "priceObservedAt",
]);

/**
 * A row with its signs (and a stock's valuation) replaced by freshly stored readings. A field
 * the readings do not mention keeps the row's value; a null one replaces it. A lookup without
 * signs returns the row unchanged.
 *
 * @param {object} row
 * @param {{ signs?: object, metricsAsOf?: string|null }|null|undefined} readings
 */
export function withFreshReadings(row, readings) {
  if (!hasReadings(readings)) return row;
  const next = {
    ...row,
    signs: readings.signs,
    metricsAsOf: readings.metricsAsOf || row.metricsAsOf || null,
  };
  for (const field of REFRESHED_FIELDS) {
    if (readings[field] !== undefined) next[field] = readings[field];
  }
  return next;
}

export function hasReadings(row) {
  return Object.keys(row?.signs || {}).length > 0;
}

export function sameSigns(a, b) {
  const left = a?.signs || {};
  const right = b?.signs || {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (left[key] !== right[key]) return false;
  }
  return (a.etfLabel || null) === (b.etfLabel || null);
}

/** A row that already carries a seat decision (score, reason, and comparison). */
export function decided(row) {
  return row && row.score != null && row.reason && Array.isArray(row.compared);
}

/** Any price or metrics stamp older than the price-linked freshness window. */
export function isStaleSeat(row, now) {
  const stamps = [row?.metricsAsOf, row?.priceObservedAt]
    .map((value) => toIsoTime(value))
    .filter(Boolean);
  if (!stamps.length) return false;
  return stamps.some((iso) => now.getTime() - new Date(iso).getTime() > PRICE_LINKED_FRESHNESS_MS);
}

/** Two names in different ETF labels, sectors, or industries (raw levels are not comparable). */
export function groupsDiffer(a, b) {
  if (a?.type === "etf" || b?.type === "etf") {
    return Boolean(a?.etfLabel && b?.etfLabel && a.etfLabel !== b.etfLabel);
  }
  const sectorDiff = Boolean(a?.sector && b?.sector && a.sector !== b.sector);
  const industryDiff = Boolean(a?.industry && b?.industry && a.industry !== b.industry);
  return sectorDiff || industryDiff;
}

export function groupLabel(row) {
  if (row?.type === "etf") return row.etfLabel ? `label ${row.etfLabel}` : "unlabeled fund";
  const bits = [];
  if (row?.sector) bits.push(row.sector);
  if (row?.industry) bits.push(row.industry);
  return bits.join(" / ") || "group not stored";
}
