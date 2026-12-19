import {
  getMetricsForAPI,
  shouldInvertPercentileCategory,
  STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER,
} from "@buydy/iso-business-types";
import { isBuybackEtf } from "@buydy/se-etf-catalog";
import { readCashQuality } from "./cashQualityReading.js";

export const BUY_QUALITY_CASH_IDS = Object.freeze([
  "CashROECurrent",
  "CfoToNetIncomeCurrent",
  "FCFConversionCurrent",
]);

export const MIN_DCF_UPSIDE = STOCK_HEATMAP_SYSTEM_MIN_DCF_UPSIDE_FILTER.value;

export function finiteNum(value) {
  if (value == null || typeof value === "boolean") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Single canonical check for the absolute buy quality bar across `@buydy/se-agent-gateway`
 * and `@buydy/se-agent`. Stocks require DCF quality HIGH, DCF upside >= floor (0.5),
 * and positive stored values for all three cash-quality metrics from a statement under 18 months old; ETFs require label `buyback`.
 *
 * @param {{ type?: string, dcfQuality?: string|null, etfLabel?: string|null, upsidePct?: number|null, signs?: object }} row
 */
export function clearsBuyQualityBar(row) {
  if (row?.type === "etf") return String(row.etfLabel || "").toLowerCase() === "buyback";
  if (String(row?.dcfQuality || "").toUpperCase() !== "HIGH") return false;
  const signs = row?.signs && typeof row.signs === "object" ? row.signs : {};
  const upside = finiteNum(signs.ValuationDCF_Upside ?? row?.upsidePct);
  if (upside == null || upside < MIN_DCF_UPSIDE) return false;
  const { quality, ratios } = readCashQuality(row, (id) => finiteNum(signs[id]), finiteNum);
  if (quality !== "HIGH") return false;
  return ratios.every((value) => value != null && value > 0);
}

let cachedPolarity;

export function metricPolarityById() {
  if (cachedPolarity) return cachedPolarity;
  const map = new Map();
  for (const m of getMetricsForAPI()) {
    if (!m?.id || m.enabled === false) continue;
    map.set(m.id, !shouldInvertPercentileCategory(m.category));
  }
  map.set("lynchUpside", true);
  map.set("etfExpenseRatio", false);
  map.set("dividendYield", true);
  map.set("etfReturn1Y", true);
  map.set("etfTop10Weight", false);
  map.set("marketCap", true);
  map.set("DistanceFrom1YLow", false);
  cachedPolarity = map;
  return map;
}

/**
 * Deterministic conviction score (0–100) computed strictly from stored Buydy readings.
 * Never invents missing metrics and never compares raw currency figures across sectors.
 *
 * @param {object} row
 * @returns {number}
 */
export function opportunityConviction(row) {
  if (!row || typeof row !== "object") return 0;
  const signs = row.signs && typeof row.signs === "object" ? row.signs : {};
  const polarity = metricPolarityById();
  let pts = clearsBuyQualityBar(row) ? 40 : 0;

  if (row.type === "etf") {
    if (isBuybackEtf(row.etfLabel || row.label)) pts += 10;
    const exp = finiteNum(signs.etfExpenseRatio);
    if (exp != null && exp < 0.005) pts += 3;
    const dy = finiteNum(signs.dividendYield);
    if (dy != null && dy > 0) pts += 3;
  } else {
    const q = String(row.dcfQuality || "").toUpperCase();
    if (q === "HIGH") pts += 10;
    else if (q === "LOW") pts += 2;
    const upside = finiteNum(signs.ValuationDCF_Upside ?? row.upsidePct);
    if (upside != null) {
      pts += Math.max(-6, Math.min(20, upside * 10));
    }
    for (const id of BUY_QUALITY_CASH_IDS) {
      const val = finiteNum(signs[id]);
      if (val == null) continue;
      pts += val > 0 ? 3 : -4;
    }
  }

  let peerSum = 0;
  let peerCount = 0;
  for (const [key, rawVal] of Object.entries(signs)) {
    if (
      !key.startsWith("universe:") &&
      !key.startsWith("sector:") &&
      !key.startsWith("industry:") &&
      !key.startsWith("label:")
    ) {
      continue;
    }
    const val = finiteNum(rawVal);
    if (val == null || val < 0 || val > 1) continue;
    const baseId = key.slice(key.indexOf(":") + 1);
    if (!polarity.has(baseId)) continue;
    peerSum += polarity.get(baseId) ? val : 1 - val;
    peerCount += 1;
  }
  if (peerCount > 0) {
    const avgStanding = peerSum / peerCount;
    const breadth = Math.min(peerCount / 5, 1);
    pts += avgStanding * 18 * breadth;
  }
  if (row.filing === "reachable") pts += 2;

  return Math.round(Math.max(0, Math.min(100, pts)) * 100) / 100;
}

/**
 * Rank already-read candidates by buy-bar clearance, polarity-adjusted percentile conviction,
 * and DCF upside, while evaluating position slots and reserved-cash budget limits.
 * Never invents missing numbers.
 *
 * @param {{ candidates?: Array<object>, limits?: object, positions?: Array<object>, account?: object }} input
 */
export function evaluateGoal(input = {}) {
  const candidates = Array.isArray(input.candidates) ? input.candidates : [];
  const limits = input.limits || {};
  const positions = Array.isArray(input.positions) ? input.positions : [];
  const account = input.account || {};

  const heldSymbols = new Set(
    positions
      .filter((p) => (finiteNum(p?.quantity ?? p?.qty) || 0) > 0)
      .map((p) =>
        String(p?.buydySymbol || p?.symbol || "")
          .trim()
          .toUpperCase()
      )
      .filter(Boolean)
  );
  const positionCount = heldSymbols.size || positions.length;
  const maxPositions = Number(limits.maxOpenPositions) || 0;
  const maxWeight = Number(limits.maxPositionWeightPct) || null;
  const maxNotional = Number(limits.maxNotionalUsd) || null;
  const room = maxPositions > 0 ? Math.max(maxPositions - positionCount, 0) : null;

  const equityUsd = finiteNum(account.netLiquidationUsd ?? account.equity ?? account.cash);
  const deployedUsd = positions.reduce((sum, p) => {
    const mv = finiteNum(p?.marketValue);
    if (mv != null && mv > 0) return sum + mv;
    const q = finiteNum(p?.quantity ?? p?.qty) || 0;
    const px = finiteNum(p?.marketPrice ?? p?.avgPrice ?? p?.avgCostPrice) || 0;
    return sum + q * px;
  }, 0);
  const reservedCashPct = Number(limits.reservedCashPct) || 0;
  const remainingBudgetUsd =
    equityUsd != null && equityUsd > 0
      ? Math.max(0, equityUsd * (1 - reservedCashPct / 100) - deployedUsd)
      : null;

  const ranked = candidates
    .map((row) => {
      const symbol = row?.symbol ? String(row.symbol).trim().toUpperCase() : null;
      const signs = row?.signs && typeof row.signs === "object" ? row.signs : {};
      let readings = 0;
      for (const rawVal of Object.values(signs)) {
        if (finiteNum(rawVal) != null) readings += 1;
      }
      const upsidePct = finiteNum(row?.upsidePct ?? signs.ValuationDCF_Upside);
      const clearsBuyBar = clearsBuyQualityBar(row);
      const alreadyHeld = Boolean(symbol && heldSymbols.has(symbol));
      const conviction = opportunityConviction(row);
      return {
        symbol,
        type: row?.type || "stock",
        readings,
        upsidePct,
        dcfQuality: row?.dcfQuality || null,
        clearsBuyBar,
        alreadyHeld,
        conviction,
      };
    })
    .sort(
      (a, b) =>
        Number(a.alreadyHeld) - Number(b.alreadyHeld) ||
        Number(b.clearsBuyBar) - Number(a.clearsBuyBar) ||
        b.conviction - a.conviction ||
        (b.upsidePct ?? -Infinity) - (a.upsidePct ?? -Infinity) ||
        b.readings - a.readings
    );

  const budgetAllowed = remainingBudgetUsd == null || remainingBudgetUsd > 0;
  const slotAllowed = room == null || room > 0;
  const constraints = {
    positionRoom: room,
    maxPositionWeightPct: maxWeight,
    maxNotionalUsd: maxNotional,
    remainingBudgetUsd:
      remainingBudgetUsd != null ? Math.round(remainingBudgetUsd * 100) / 100 : null,
    heldSymbols: [...heldSymbols],
    buyAllowed: slotAllowed && budgetAllowed,
  };

  return {
    ranked: ranked.slice(0, 2),
    rejected: ranked.slice(2).map((row) => row.symbol),
    constraints,
    holdCash: ranked.length === 0 || ranked[0].readings === 0 || !constraints.buyAllowed,
  };
}
