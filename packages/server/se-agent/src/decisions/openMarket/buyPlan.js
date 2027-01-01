import { clearsBuyQualityBar, rowFailsStoredBuyBar } from "../buyQualityBar.js";
import {
  compareSeatedQuality,
  isConfirmedSeat,
  opportunityConviction,
  POOL_SIZE,
} from "../../journal/opportunitySlate.js";
import { exchangeCloseRanker } from "../../sessions/closeRank.js";
import { exchangeLabel, symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { upperText } from "../../shared/text.js";
import { contractCooldownSymbols } from "../contractCooldown.js";
import { saleCooldownSymbols } from "../postSaleCooldown.js";
import { isVenueCooled, venueCooldownExchanges } from "../venueCooldown.js";

function upperSet(values) {
  return new Set(Array.from(values || [], upperText).filter(Boolean));
}

/** ETFs must clear the full bar; stocks only must not fail the stored bar to stay in view. */
function passesStoredBar(row) {
  return row?.type === "etf" ? clearsBuyQualityBar(row) : !rowFailsStoredBuyBar(row);
}

function keepPresetOnly(due, focusSet, preset) {
  return due.filter((item) => {
    const exchange = upperText(
      exchangeLabel(item.session?.exchange).exchange || item.session?.exchange
    );
    if (!focusSet.has(exchange)) return true;
    return preset.has(item.symbol) || item.row?.preset !== true;
  });
}

/**
 * Strongest seat first, by the same seat order the bank ranks with. The clock only breaks a
 * tie: between two equally strong names, the one whose market closes sooner goes first.
 */
function qualityFirstComparator(now) {
  const rank = exchangeCloseRanker(now);
  const closeIndex = (item) => rank(String(item.session?.exchange || "").toUpperCase());
  return (a, b) => {
    const quality = compareSeatedQuality(a.row, b.row);
    if (quality !== 0) return quality;
    return closeIndex(a) - closeIndex(b);
  };
}

function buyZoneOf(options) {
  const n = Number(options.buyZone);
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : POOL_SIZE;
}

/**
 * Bank rank inside each pool among confirmed seats (1 = strongest). Names past `buyZone` are
 * not bought: an open market never lowers the bar a buy must clear. A provisional seat (research
 * not qualified yet) has no rank, so it neither buys nor holds a buy-zone place.
 */
export function bankRanks(rows) {
  const ranks = new Map();
  for (const type of ["stock", "etf"]) {
    const pool = (rows || []).filter(
      (row) =>
        (row?.type === "etf" ? "etf" : "stock") === type &&
        upperText(row?.symbol) &&
        isConfirmedSeat(row)
    );
    pool.sort(compareSeatedQuality);
    pool.forEach((row, index) => {
      const symbol = upperText(row.symbol);
      if (!ranks.has(symbol)) ranks.set(symbol, index + 1);
    });
  }
  return ranks;
}

/**
 * Seated names in the bank's buy zone that clear the buy bar, are not already held or
 * working, and whose market is open now. Strongest first by the bank's seat order; the
 * soonest close only breaks a tie. `belowZone` holds seated names ranked past the buy zone;
 * `unconfirmed` holds seats whose research has not qualified them yet.
 * `watch` holds the wider continuous names that do not clear the buy bar.
 * `focusExchange` plus `presetSymbols` keeps only that opening market's shortlist.
 *
 * @param {Array<object>} rows the bank (board) rows
 * @param {Date} [now]
 * @param {{ heldSymbols?: Iterable<string>, workingSymbols?: Iterable<string>, focusExchange?: string, focusExchanges?: string[], presetSymbols?: Iterable<string>, buyZone?: number, cooldownDir?: string }} [options]
 */
export function openMarketBuyPlan(rows, now = new Date(), options = {}) {
  const held = upperSet(options.heldSymbols);
  const working = upperSet(options.workingSymbols);
  const cooldownDir = { dir: options.cooldownDir };
  const cooled = saleCooldownSymbols(now, cooldownDir);
  const venues = venueCooldownExchanges(now, cooldownDir);
  const unlisted = contractCooldownSymbols(now, cooldownDir);
  const focusSet = new Set(
    [options.focusExchange, ...(options.focusExchanges || [])].map(upperText).filter(Boolean)
  );
  const preset = upperSet(options.presetSymbols);
  const zone = buyZoneOf(options);
  const refused = (symbol) =>
    held.has(symbol) ||
    working.has(symbol) ||
    cooled.has(symbol) ||
    isVenueCooled(symbol, venues) ||
    unlisted.has(symbol);
  // A name that cannot be bought now must not use up a buy-zone place.
  const candidates = (rows || []).filter((row) => {
    const symbol = upperText(row?.symbol);
    return symbol && !refused(symbol);
  });
  const ranks = bankRanks(candidates);
  let due = [];
  const waiting = [];
  const watch = [];
  const belowZone = [];
  const unconfirmed = [];
  for (const row of candidates) {
    const symbol = upperText(row.symbol);
    if (!passesStoredBar(row)) continue;
    const session = symbolExchangeSession(symbol, now);
    const bankRank = ranks.get(symbol) ?? null;
    const item = {
      symbol,
      row,
      session,
      bankRank,
      conviction: opportunityConviction(row),
    };
    if (!clearsBuyQualityBar(row)) watch.push(item);
    else if (!isConfirmedSeat(row)) unconfirmed.push(item);
    else if (bankRank == null || bankRank > zone) belowZone.push(item);
    else if (session.known && session.isOpen === true) due.push(item);
    else waiting.push(item);
  }
  if (focusSet.size && preset.size) due = keepPresetOnly(due, focusSet, preset);
  due.sort(qualityFirstComparator(now));
  return { due, waiting, watch, belowZone, unconfirmed };
}

export function openMarketBuyCandidates(rows, now = new Date(), options = {}) {
  return openMarketBuyPlan(rows, now, options).due;
}
