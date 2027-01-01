import logger from "@buydy/se-logger";
import { opportunityConviction } from "@buydy/se-agent-gateway";
import { buildDuelSummary, buildEtfLabelDuel } from "../../decisions/boardDuel.js";
import { clearsBuyQualityBar } from "../../decisions/buyQualityBar.js";
import { isCashStatementStale } from "../../research/readingFreshness.js";
import { finiteReading } from "../../shared/numbers.js";
import { unbuyableReason } from "../../decisions/unbuyable.js";
import { passesSeatLiquidityGate } from "../../decisions/liquidity.js";
import { compareShared, selfGapRows, sharedCount } from "./compareShared.js";
import { openSpotReason, reasonFor, refreshGaps } from "./seatReason.js";
import {
  decided,
  groupsDiffer,
  hasReadings,
  isRemovedStatus,
  sameSigns,
  seatLimit,
  symbolOf,
  withKeptSigns,
} from "./slateRows.js";

function buyTier(row) {
  return clearsBuyQualityBar(row) ? 1 : 0;
}

function storedConviction(row) {
  return finiteReading(row?.conviction) ?? opportunityConviction(row);
}

function upsideRank(row) {
  return (
    finiteReading(row?.upsidePct) ??
    finiteReading(row?.signs?.ValuationDCF_Upside) ??
    Number.NEGATIVE_INFINITY
  );
}

function cashRank(row) {
  if (isCashStatementStale(row?.cashQuality)) return 0;
  const quality = String(row?.cashQuality?.quality || "").toUpperCase();
  if (quality === "HIGH") return 2;
  return quality ? 1 : 0;
}

/**
 * Strongest first. Duel margin is not a rank: a duel only decides who enters a full
 * board of open seats. Once seated, order is buy bar, conviction, DCF upside, cash quality.
 */
export function compareSeatedQuality(a, b) {
  const tier = buyTier(b) - buyTier(a);
  if (tier !== 0) return tier;
  const conv = storedConviction(b) - storedConviction(a);
  if (conv !== 0) return conv;
  const upside = upsideRank(b) - upsideRank(a);
  if (upside !== 0) return upside;
  const cash = cashRank(b) - cashRank(a);
  if (cash !== 0) return cash;
  return String(b?.updatedAt || "").localeCompare(String(a?.updatedAt || ""));
}

/** Lowest buy tier, then conviction, then DCF upside, then cash quality, then oldest update. */
export function weakestOf(rows) {
  if (!rows.length) return null;
  return [...rows].sort((a, b) => compareSeatedQuality(b, a))[0];
}

function admitReady(row) {
  return row.signs && hasReadings(row) ? row : null;
}

function decisiveRounds(duel, format) {
  return duel.metricBreakdown
    .filter((row) => row.result === "win" || row.result === "loss")
    .map(format)
    .join("; ");
}

/** Net rounds a duel loser may trail by and still sit on the bench. */
const DEFAULT_BENCH_MARGIN = 2;

/**
 * Per-pool duel against a full board. `opponent` picks the seat to challenge.
 * The clock never picks it: a closed or stale seat is not a weaker seat.
 */
const DUEL_POOLS = Object.freeze({
  stock: {
    opponent: (c) => c.weakest,
    duel: buildDuelSummary,
    reason(symbol, duel) {
      if (duel.tieBreakMetric && duel.tieBreakWon) {
        return `${symbol} beats weakest seat ${duel.weakestSeatSymbol} on ${duel.tieBreakMetric} after ${duel.wins}-${duel.losses} across ${duel.sharedRounds} rounds.`;
      }
      const rounds = decisiveRounds(
        duel,
        (row) => `${row.metric} ${row.level} percentile: ${row.candidatePct} vs ${row.boardPct}`
      );
      return `${symbol} beats weakest seat ${duel.weakestSeatSymbol} ${duel.wins}-${duel.losses} across ${duel.sharedRounds} rounds. ${rounds}. Raw levels were not used.`;
    },
  },
  etf: {
    opponent: (c) => weakestOf(c.sameLabel),
    duel: buildEtfLabelDuel,
    reason(symbol, duel, label) {
      if (duel.tieBreakWon) {
        return `${symbol} takes the ${label} seat from ${duel.weakestSeatSymbol} on a ${duel.cumulativeGap} cumulative percentile gap with no round lost.`;
      }
      const rounds = decisiveRounds(
        duel,
        (row) => `${row.metric}: ${row.candidatePct} vs ${row.boardPct}`
      );
      return `${symbol} beats weakest ${label} seat ${duel.weakestSeatSymbol} ${duel.wins}-${duel.losses}. ${rounds}.`;
    },
  },
});

/** One pool's board while incoming rows are placed. */
class PoolBoard {
  constructor(rows, removed, options) {
    this.now = options.now instanceof Date ? options.now : new Date();
    this.pool = options.pool;
    this.size = seatLimit(options.pool, options.seats);
    this.seatUsd = options.seatUsd;
    this.buyBook = options.buyBook;
    this.minSharedRounds = options.minSharedRounds;
    const margin = Number(options.benchMarginRounds);
    this.benchMargin = Number.isFinite(margin) && margin >= 0 ? margin : DEFAULT_BENCH_MARGIN;
    this.benched = Array.isArray(options.benched) ? options.benched : null;
    this.removed = removed;
    this.bySymbol = new Map();
    for (const row of rows) {
      if (!hasReadings(row)) continue;
      const block = this.blockReason(row);
      if (block) {
        removed.push({ symbol: row.symbol, reason: block });
        continue;
      }
      this.bySymbol.set(row.symbol, row);
    }
  }

  /** A seat is a place in the buy queue: a name that cannot be bought does not hold one. */
  blockReason(row) {
    const unbuyable = unbuyableReason(row, this.buyBook);
    if (unbuyable) {
      logger.business("[agent] slateSeatRefused", {
        action: "slateSeatRefused",
        reason: unbuyable,
        symbol: row.symbol,
        sector: row.sector ?? null,
      });
      return unbuyable;
    }
    const gate = passesSeatLiquidityGate(row, this.seatUsd);
    if (!gate.ok) {
      logger.business("[agent] slateLiquidityRefused", {
        action: "slateLiquidityRefused",
        reason: gate.reason,
        symbol: row.symbol,
        adv20: row.averageDailyDollarVolume20Usd ?? null,
        seatUsd: this.seatUsd ?? null,
      });
    }
    return gate.reason;
  }

  /** A near miss the market-open sprint may re-challenge. No-op unless the caller collects. */
  bench(row, reason, gap = null) {
    if (!this.benched || !row?.symbol) return;
    this.benched.push({
      symbol: row.symbol,
      type: row.type,
      reason,
      gap,
      benchedAt: this.now.toISOString(),
      row,
    });
  }

  /** Seat `row` for `symbol`, removing `victim` with the same reason when one is named. */
  seat(symbol, row, victim = null) {
    if (victim) {
      const displaced = this.bySymbol.get(victim);
      this.bySymbol.delete(victim);
      this.removed.push({ symbol: victim, reason: row.reason });
      this.bench(displaced, `Displaced by ${symbol}.`);
    }
    this.bySymbol.set(symbol, row);
  }

  place(row) {
    const symbol = symbolOf(row);
    if (!symbol) return;
    if (isRemovedStatus(row)) {
      if (this.bySymbol.delete(symbol)) this.removed.push({ symbol, reason: "Removed." });
      return;
    }
    const normalized = admitReady(row);
    if (!normalized) return;
    const block = this.blockReason(normalized);
    if (block) {
      if (this.bySymbol.delete(symbol)) this.removed.push({ symbol, reason: block });
      else this.removed.push({ symbol, reason: block });
      return;
    }
    const prior = this.bySymbol.get(symbol);
    // A name new to the board with no research verdict (a thesis row, not a case) is provisional.
    if (!prior && !normalized.researchStatus) normalized.researchStatus = "OPEN";
    // A row that already carries its seat decision keeps it only while there is room.
    // On a full board it must win a duel like any other name.
    if (!prior && decided(normalized) && this.bySymbol.size < this.size) {
      this.bySymbol.set(symbol, normalized);
      return;
    }
    if (prior && sameSigns(prior, normalized)) {
      // Same readings, new research verdict (for example OPEN -> QUALIFIED): keep the seat, take the verdict.
      if (normalized.researchStatus && normalized.researchStatus !== prior.researchStatus) {
        this.bySymbol.set(symbol, { ...prior, researchStatus: normalized.researchStatus });
      }
      return;
    }
    const challenge = this.challengeFor(symbol, normalized);
    if (this.bySymbol.size < this.size || prior) {
      this.seatOpenSpot(symbol, withKeptSigns(prior, normalized), challenge.weakest);
      return;
    }
    if (!challenge.candClears && challenge.weakest && clearsBuyQualityBar(challenge.weakest))
      return;
    this.challengeFullBoard(symbol, normalized, challenge);
  }

  challengeFor(symbol, normalized) {
    const others = [...this.bySymbol.values()].filter((item) => item.symbol !== symbol);
    const candClears = clearsBuyQualityBar(normalized);
    const label = normalized.etfLabel || null;
    return {
      others,
      candClears,
      weakest: weakestOf(others),
      label,
      sameLabel: others.filter((item) => label && item.etfLabel === label),
    };
  }

  seatOpenSpot(symbol, seated, weakest) {
    const comparison = weakest
      ? compareShared(seated, weakest)
      : { score: 0, compared: selfGapRows(seated) };
    const shared = weakest ? sharedCount(comparison) : 0;
    this.seat(symbol, {
      ...seated,
      conviction: opportunityConviction(seated),
      score: shared ? comparison.score : 0,
      reason:
        weakest && (shared || groupsDiffer(seated, weakest))
          ? reasonFor(comparison, seated, weakest)
          : openSpotReason(comparison, seated),
      compared: comparison.compared,
    });
  }

  challengeFullBoard(symbol, normalized, challenge) {
    const strategy = DUEL_POOLS[this.pool];
    if (!strategy) return;
    const opponent = strategy.opponent(challenge);
    if (!opponent) return;
    const duel = strategy.duel(normalized, opponent, { minSharedRounds: this.minSharedRounds });
    if (duel.displacement === "INSUFFICIENT_SHARED_ROUNDS") {
      logger.business("[agent] slateDuelSkipped", {
        action: "slateDuelSkipped",
        reason: "insufficient_shared_rounds",
        challenger: normalized.symbol,
        incumbent: opponent.symbol,
        sharedRounds: duel.sharedRounds,
      });
      const comparable = this.comparableOpponent(normalized, challenge, opponent, strategy);
      if (comparable) {
        this.settleDuel(symbol, normalized, challenge, strategy, comparable);
        return;
      }
      // A raw lead never displaces across groups; the name waits on the bench instead.
      this.bench(normalized, `Too few shared rounds against ${opponent.symbol}.`, null);
      return;
    }
    this.settleDuel(symbol, normalized, challenge, strategy, { opponent, duel });
  }

  /**
   * When the weakest seat shares too few peer rounds to score a duel, the weakest seat in the
   * board's lower half that does share enough rounds is challenged instead. Only peer
   * percentiles are compared, never raw values across groups, and a top-half seat is never
   * put at risk this way.
   */
  comparableOpponent(normalized, challenge, skip, strategy) {
    if (this.pool !== "stock") return null;
    const ordered = [...challenge.others].sort((a, b) => compareSeatedQuality(b, a));
    const lowerHalf = ordered.slice(0, Math.ceil(ordered.length / 2));
    for (const seat of lowerHalf) {
      if (seat.symbol === skip.symbol) continue;
      const duel = strategy.duel(normalized, seat, { minSharedRounds: this.minSharedRounds });
      if (duel.displacement !== "INSUFFICIENT_SHARED_ROUNDS") return { opponent: seat, duel };
    }
    return null;
  }

  settleDuel(symbol, normalized, challenge, strategy, { opponent, duel }) {
    if (!(duel.netScore > 0 || duel.tieBreakWon)) {
      if (duel.netScore >= -this.benchMargin) {
        this.bench(
          normalized,
          `Lost to ${opponent.symbol} ${duel.wins}-${duel.losses} across ${duel.sharedRounds} rounds.`,
          duel.netScore
        );
      }
      return;
    }
    this.seat(
      symbol,
      {
        ...normalized,
        conviction: opportunityConviction(normalized),
        score: duel.tieBreakWon ? duel.cumulativeGap : duel.netScore,
        sharedRounds: duel.sharedRounds,
        reason: strategy.reason(normalized.symbol, duel, challenge.label),
        compared: duel.metricBreakdown,
        duel,
      },
      opponent.symbol
    );
  }

  ranked() {
    for (const symbol of [...this.bySymbol.keys()]) {
      const refreshed = refreshGaps(this.bySymbol.get(symbol), [...this.bySymbol.values()]);
      this.bySymbol.set(symbol, {
        ...refreshed,
        conviction: opportunityConviction(refreshed),
      });
    }
    const ordered = [...this.bySymbol.values()].sort(compareSeatedQuality);
    for (const row of ordered.slice(this.size)) {
      this.removed.push({ symbol: row.symbol, reason: "Below the last seat." });
      this.bench(row, "Below the last seat.");
    }
    return ordered.slice(0, this.size);
  }
}

/**
 * Place incoming rows on one pool's board and return it strongest first.
 * Removed names are appended to `removed`.
 *
 * @param {Array<object>} rows normalized seated rows
 * @param {Array<object>} incoming normalized incoming rows or removal markers
 * @param {Array<{symbol: string, reason: string}>} removed
 * @param {{ now?: Date, pool: "stock"|"etf", seats?: { stock?: number, etf?: number }, benched?: object[], benchMarginRounds?: number }} options
 */
export function rankPool(rows, incoming, removed, options = {}) {
  const board = new PoolBoard(rows, removed, options);
  for (const row of incoming) board.place(row);
  return board.ranked();
}
