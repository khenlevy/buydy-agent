import {
  bankRanks,
  dueHorizons,
  extractStoredCompanyPrice,
  forwardEdge,
  isCapacityRefusal,
  loadCompaniesFromDeepDive,
  nextHighWater,
  outcomeSymbols,
  pickRotation,
  scoreOutcome,
  summarizeShadow,
  symbolExchangeSession,
  trailShadow,
} from "@buydy/se-agent";
import { readPicks } from "../picksFile.js";
import { readHoldingShadow, writeHoldingShadow } from "./holdingShadowFile.js";

/**
 * Shadow holding management. Nothing here places or cancels an order: it scores each holding
 * and each capacity-blocked bank candidate on the same 20-day forward edge, logs what a
 * rotation or a trailing exit would have done, and later scores those calls (and every real
 * sale the code sends) against the stored prices 10 and 20 trading days on. See the rules doc for the gates.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** A holding not checked for this long is treated as sold and leaves the shadow. */
const HOLDING_KEEP_MS = 3 * DAY_MS;
const PRICE_SECTIONS = ["listing", "metrics", "valuation", "technicals"];
const MAX_PRICE_SYMBOLS = 40;
/** A horizon that still has no price after this many tries is marked unpriced. */
const MAX_PRICE_MISSES = 5;

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

function errorText(err) {
  return err?.message || String(err);
}

/** Rotation runs unless `stagnationRotation` is off; the trail check unless `trailingExit` is off. */
export function shadowModes(settings) {
  return {
    rotation: (settings?.stagnationRotation ?? "shadow") !== "off",
    trail: (settings?.trailingExit ?? "shadow") !== "off",
  };
}

function addEntry(shadow, entry) {
  if (shadow.entries.some((row) => row.id === entry.id)) return false;
  shadow.entries.push({ ...entry, outcomes: {} });
  return true;
}

/**
 * Score one checked holding, track its high-water mark, and log a trailing-exit disagreement.
 * Mutates `shadow`. Returns the edge and trail verdict, or null when there is nothing to score.
 *
 * @param {object} shadow file contents
 * @param {object} sellRes `executeOpenMarketSell` result
 * @param {{ settings?: object, now: Date, modes?: { trail: boolean } }} ctx
 */
export function recordHoldingCheck(shadow, sellRes, { settings = {}, now, modes }) {
  const symbol = upper(sellRes?.symbol);
  const readings = sellRes?.readings;
  if (!symbol || !readings || !["HOLD", "SELL"].includes(sellRes.action)) return null;
  const prior = shadow.holdings[symbol];
  const samePosition = prior && prior.entryPrice === (readings.entryPrice ?? null);
  const priorHigh = samePosition ? prior.highWater : null;
  const edge = forwardEdge(readings, settings);
  const reasons = Array.isArray(sellRes.reasons) ? sellRes.reasons : [];
  const trail =
    modes?.trail === false
      ? null
      : trailShadow(
          {
            action: sellRes.action,
            reasons,
            price: readings.price,
            entryPrice: readings.entryPrice,
            stop: readings.stop,
            atr: readings.atr,
            highWater: priorHigh,
            trend: edge.trend,
          },
          settings
        );
  // A holding the code is selling has no forward score: its thesis exit outranks the edge.
  const storedEdge =
    sellRes.action === "SELL" ? { ...edge, edgePct: null, gap: "thesis_exit" } : edge;
  shadow.holdings[symbol] = {
    symbol,
    action: sellRes.action,
    reasons,
    checkedAt: now.toISOString(),
    entryPrice: readings.entryPrice ?? null,
    highWater: nextHighWater(priorHigh, readings.price, readings.entryPrice),
    readings,
    edge: storedEdge,
    trail: trail?.verdict || null,
  };
  const position = `${symbol}:${readings.entryPrice ?? "?"}`;
  if (sellRes.action === "SELL" && sellRes.placed === true) {
    // A sale the code sent: its after-sale move is measured per exit reason. The decision-time
    // stored USD price is the baseline (a broker fill can be in the listing currency).
    addEntry(shadow, {
      id: `sell:${position}:${dayKey(now)}`,
      kind: "sell",
      at: now.toISOString(),
      symbol,
      price: readings.price,
      reason: reasons[0] || null,
      reasons,
    });
  }
  if (sellRes.action === "HOLD" && sellRes.skippedExitReasons?.length) {
    // The live rule kept a winner the old rule would have sold: score what keeping it earned.
    addEntry(shadow, {
      id: `winner_kept:${position}`,
      kind: "winner_kept",
      at: now.toISOString(),
      symbol,
      price: readings.price,
      protectiveStop: Math.max(trail?.protectiveStop ?? 0, readings.stop ?? 0) || null,
      reasons: sellRes.skippedExitReasons,
    });
  }
  if (trail?.verdict === "would_hold") {
    addEntry(shadow, {
      id: `trail_hold:${position}`,
      kind: "trail_hold",
      at: now.toISOString(),
      symbol,
      price: readings.price,
      protectiveStop: trail.protectiveStop,
      reasons,
      detail: trail,
    });
  } else if (trail?.verdict === "would_sell") {
    addEntry(shadow, {
      id: `trail_sell:${position}`,
      kind: "trail_sell",
      at: now.toISOString(),
      symbol,
      price: readings.price,
      detail: trail,
    });
  }
  return { edge: storedEdge, trail };
}

/**
 * A buy refused for capacity: would selling the weakest holding to fund it pay?
 * Mutates `shadow` with a `rotate` entry when it would. Returns the verdict, or null.
 *
 * @param {object} shadow
 * @param {object} buyRes `executeOpenMarketBuy` refusal with `readings` and `bankRank`
 * @param {{ settings?: object, now: Date, ranks?: Map<string, number>,
 *   isOpen?: (symbol: string, now: Date) => boolean }} ctx
 */
export function recordRotationCheck(shadow, buyRes, ctx) {
  const { settings = {}, now } = ctx;
  if (!isCapacityRefusal(buyRes?.reason) || !buyRes?.readings || !buyRes.symbol) return null;
  const isOpen = ctx.isOpen || ((symbol, at) => symbolExchangeSession(symbol, at).isOpen === true);
  const ranks = ctx.ranks || new Map();
  const symbol = upper(buyRes.symbol);
  const candidateEdge = forwardEdge(buyRes.readings, settings);
  const holdings = Object.values(shadow.holdings).map((row) => ({
    symbol: row.symbol,
    action: row.action,
    edgePct: row.edge?.edgePct ?? null,
    checkedAt: row.checkedAt,
    sellableNow: isOpen(row.symbol, now),
    heldTradingDays: row.edge?.heldTradingDays ?? null,
    nearTarget: row.edge?.nearTarget === true,
    bankRank: ranks.get(row.symbol) ?? null,
  }));
  const verdict = pickRotation({
    candidate: { symbol, edgePct: candidateEdge.edgePct, bankRank: buyRes.bankRank ?? null },
    holdings,
    recentRotations: shadow.entries.filter((row) => row.kind === "rotate"),
    now,
    settings,
  });
  if (verdict.action === "ROTATE") {
    const out = shadow.holdings[verdict.out];
    addEntry(shadow, {
      id: `rotate:${symbol}:${verdict.out}:${dayKey(now)}`,
      kind: "rotate",
      at: now.toISOString(),
      symbol: verdict.out,
      price: out?.readings?.price ?? null,
      other: { symbol, price: buyRes.readings.price ?? null },
      blockedBy: buyRes.reason,
      detail: { ...verdict, candidateEdge, outEdge: out?.edge || null },
    });
  }
  return { ...verdict, candidateEdge };
}

/** Latest stored USD price per symbol, from one deep-dive read. */
export async function fetchStoredPrices(dataProvider, symbols) {
  const companies = await loadCompaniesFromDeepDive(dataProvider, symbols, PRICE_SECTIONS);
  const prices = {};
  for (const company of companies) {
    const symbol = upper(company?.symbol || company?.company?.symbol);
    const price = extractStoredCompanyPrice(company)?.limitPrice;
    if (symbol && Number(price) > 0) prices[symbol] = Number(price);
  }
  return prices;
}

/**
 * Fill each outcome whose horizon has passed. Mutates `shadow`; returns how many were filled.
 *
 * @param {object} shadow
 * @param {{ now: Date, settings?: object,
 *   fetchPrices: (symbols: string[]) => Promise<Record<string, number>> }} ctx
 */
export async function scoreDueOutcomes(shadow, { now, settings = {}, fetchPrices }) {
  const due = shadow.entries.filter((entry) => dueHorizons(entry, now).length > 0);
  if (!due.length) return 0;
  const symbols = [...new Set(due.flatMap(outcomeSymbols))].slice(0, MAX_PRICE_SYMBOLS);
  const prices = await fetchPrices(symbols);
  let filled = 0;
  for (const entry of due) {
    for (const horizon of dueHorizons(entry, now)) {
      const value = scoreOutcome(entry, prices, settings);
      if (value != null) {
        entry.outcomes[horizon] = value;
        filled += 1;
        continue;
      }
      entry.priceMisses = (entry.priceMisses || 0) + 1;
      if (entry.priceMisses >= MAX_PRICE_MISSES) entry.outcomes[horizon] = "unpriced";
    }
  }
  return filled;
}

function pruneHoldings(shadow, now) {
  for (const [symbol, row] of Object.entries(shadow.holdings)) {
    const checked = Date.parse(row?.checkedAt || "");
    if (!Number.isFinite(checked) || now.getTime() - checked > HOLDING_KEEP_MS) {
      delete shadow.holdings[symbol];
    }
  }
}

/**
 * One cycle's shadow hooks. Every hook is best-effort: a failure is audited and never touches
 * a trade.
 *
 * @param {{
 *   settings?: object, dataProvider?: object, audit?: (row: object) => void, dir?: string,
 *   clock?: () => Date,
 * }} [options]
 */
export function createHoldingShadow(options = {}) {
  const settings = options.settings || {};
  const modes = shadowModes(settings);
  const audit = options.audit || (() => {});
  const clock = options.clock || (() => new Date());
  const active = modes.rotation || modes.trail;
  const failed = (step, err) => {
    try {
      audit({ kind: "holding_shadow", event: "failed", step, error: errorText(err) });
    } catch {
      /* audit is best-effort */
    }
  };
  const update = (step, fn) => {
    try {
      const shadow = readHoldingShadow(options.dir);
      const out = fn(shadow);
      writeHoldingShadow(shadow, options.dir);
      return out;
    } catch (err) {
      failed(step, err);
      return null;
    }
  };

  return {
    modes,
    onHoldingChecked(sellRes) {
      if (!active || !sellRes?.readings) return null;
      const now = clock();
      const out = update("holding", (shadow) =>
        recordHoldingCheck(shadow, sellRes, { settings, now, modes })
      );
      const verdict = out?.trail?.verdict;
      if (verdict === "would_hold" || verdict === "would_sell") {
        audit({
          kind: "holding_shadow",
          event: "trail",
          symbol: upper(sellRes.symbol),
          agent: sellRes.action,
          shadow: verdict === "would_hold" ? "HOLD" : "SELL",
          reasons: sellRes.reasons || [],
          trail: out.trail,
          edgePct: out.edge?.edgePct ?? null,
        });
      }
      return out;
    },
    onBuyResult(buyRes) {
      if (!modes.rotation || !isCapacityRefusal(buyRes?.reason) || !buyRes?.readings) return null;
      const now = clock();
      const ranks = bankRanks(readPicks(options.dir).opportunities);
      const verdict = update("rotation", (shadow) =>
        recordRotationCheck(shadow, buyRes, { settings, now, ranks })
      );
      if (verdict) {
        audit({ kind: "holding_shadow", event: "rotation", blockedBy: buyRes.reason, ...verdict });
      }
      return verdict;
    },
    async settle() {
      if (!active) return null;
      const now = clock();
      try {
        const shadow = readHoldingShadow(options.dir);
        pruneHoldings(shadow, now);
        let filled = 0;
        if (options.dataProvider) {
          filled = await scoreDueOutcomes(shadow, {
            now,
            settings,
            fetchPrices: (symbols) => fetchStoredPrices(options.dataProvider, symbols),
          });
        }
        shadow.summary = summarizeShadow(shadow.entries);
        writeHoldingShadow(shadow, options.dir);
        if (filled > 0) audit({ kind: "holding_shadow", event: "scored", filled });
        return { filled };
      } catch (err) {
        failed("settle", err);
        return null;
      }
    },
  };
}
