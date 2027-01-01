import { caseToOpportunity, keepBestOpportunities } from "@buydy/se-agent";
import { slateSeats } from "../cycle/cycleState.js";
import { seatEvictionReason } from "../buyEviction.js";
import { readBook, readPicks, unionPicks, writeBook } from "../picksFile.js";
import { bookSalesFromOutcomes } from "./closedOutcomes.js";
import { extractEvaluatedOpportunities } from "./toolCallExtract.js";

/** Above any real book: a dropped holding would look sold. */
const BOOK_POSITIONS = 200;
const BOOK_ORDERS = 12;
const BOOK_CANDIDATES = 3;
const BOOK_SALES = 6;

function upperSymbols(rows) {
  return rows.map((row) => String(row.symbol || "").toUpperCase()).filter(Boolean);
}

/** Held symbols, and symbols with a working BUY order. */
export function occupiedSymbols(mappedPositions, mappedOrders) {
  const heldSymbolSet = new Set(upperSymbols(mappedPositions));
  const workingBuySymbolSet = new Set(
    upperSymbols(mappedOrders.filter((row) => String(row.side || "").toUpperCase() === "BUY"))
  );
  return {
    heldSymbolSet,
    workingBuySymbolSet,
    occupiedSymbolSet: new Set([...heldSymbolSet, ...workingBuySymbolSet]),
  };
}

/**
 * Rank this pass's theses and closed case against the saved board (picks.json, else the
 * scheduler's saved picks, merged with memory).
 */
export function rankSlate({
  toolCalls,
  closedCase,
  savedPicks,
  prev,
  occupiedSymbolSet,
  orderAttempts = [],
  buyBook,
}) {
  const evictedSymbols = new Set(
    (orderAttempts || [])
      .filter((attempt) => seatEvictionReason(attempt) != null)
      .map((attempt) => String(attempt.symbol || "").toUpperCase())
      .filter(Boolean)
  );
  const thesisRows = extractEvaluatedOpportunities(toolCalls).filter((row) => {
    const sym = String(row.symbol || "").toUpperCase();
    if (evictedSymbols.has(sym)) return false;
    if (!closedCase?.symbol) return true;
    return sym !== String(closedCase.symbol).toUpperCase();
  });
  const fromCase = closedCase ? caseToOpportunity(closedCase) : null;
  const keptCase =
    fromCase && !evictedSymbols.has(String(fromCase.symbol || "").toUpperCase()) ? fromCase : null;
  const currentSavedPicks = readPicks().opportunities.length
    ? readPicks().opportunities
    : savedPicks;
  const baseBoard = unionPicks(currentSavedPicks, prev.opportunities).filter(
    (row) => !evictedSymbols.has(String(row?.symbol || "").toUpperCase())
  );
  return keepBestOpportunities(
    baseBoard,
    keptCase ? [...thesisRows, keptCase] : thesisRows,
    new Date().toISOString(),
    { heldSymbols: occupiedSymbolSet, seats: slateSeats(), buyBook }
  );
}

function buyFillCounts(fills) {
  const buyCounts = new Map();
  for (const fill of fills || []) {
    if (String(fill.side || "").toUpperCase() !== "BUY") continue;
    const symbol = String(fill.buydySymbol || fill.symbol || "").toUpperCase();
    if (!symbol) continue;
    buyCounts.set(symbol, (buyCounts.get(symbol) || 0) + 1);
  }
  return buyCounts;
}

function finiteOrNull(value) {
  if (value == null || value === "") return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function topCandidates(opportunities, memory) {
  const held = new Set(
    (memory.openPositions || []).map((row) => String(row.symbol || "").toUpperCase())
  );
  return (opportunities || [])
    .map((row) => ({
      symbol: String(row.symbol || "").toUpperCase(),
      score: Number(row.score) || 0,
    }))
    .filter((row) => row.symbol && !held.has(row.symbol))
    .sort((a, b) => b.score - a.score)
    .slice(0, BOOK_CANDIDATES);
}

/**
 * Rewrite book.json from stored memory: positions with buy counts, working orders,
 * top candidates, sales (verified closes first; a broker switch clears them), readiness.
 */
export function writeBookFile({ memory, fills, slate, verifiedOutcomes, bookChanged }) {
  const buyCounts = buyFillCounts(fills);
  const candidates = topCandidates(slate.opportunities, memory);
  const priorSales = readBook().sales || [];
  const freshSales = bookSalesFromOutcomes(verifiedOutcomes);
  writeBook({
    positions: (memory.openPositions || []).slice(0, BOOK_POSITIONS).flatMap((row) => {
      const avg = finiteOrNull(row.avgCost);
      const last = finiteOrNull(row.mkt);
      const unrealizedPnl = finiteOrNull(row.uPnl);
      const qty = Number(row.qty);
      const marketValue = last != null && Number.isFinite(qty) ? last * qty : null;
      if (!row.symbol) return [];
      return [
        {
          symbol: row.symbol,
          qty: row.qty,
          avg,
          buys: buyCounts.get(String(row.symbol || "").toUpperCase()) || null,
          ...(last != null ? { last } : {}),
          ...(marketValue != null ? { marketValue } : {}),
          ...(unrealizedPnl != null ? { unrealizedPnl } : {}),
        },
      ];
    }),
    orders: (memory.openOrders || []).slice(0, BOOK_ORDERS).map((row) => ({
      symbol: row.symbol,
      side: row.side || null,
      qty: row.qty,
      limit: finiteOrNull(row.lmt),
      status: row.status || null,
    })),
    candidates,
    sales: (bookChanged ? [] : [...freshSales, ...priorSales])
      .filter((row) => row?.symbol)
      .slice(0, BOOK_SALES),
    readiness: memory.lastReadiness || null,
  });
}
