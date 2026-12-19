import { confirmedSeatSymbols } from "@buydy/se-agent";
import { readBook, readPicks, writeBook, writePicks } from "./picksFile.js";
import { bookWithOccupied, occupiedSymbols } from "./traderBook.js";

/**
 * One save for a seated slate: the picks file, the in-memory board, and the
 * book candidates.
 *
 * @param {{ slate: { opportunities?: object[], dropped?: object[] }, occupied?: string[], allowEmpty?: boolean, dir?: string }} input
 */
export function recordSlate(input) {
  const slate = input.slate || {};
  const opportunities = Array.isArray(slate.opportunities) ? slate.opportunities : [];
  const current = readPicks(input.dir);
  const saved = writePicks(opportunities, slate.dropped?.[0] || current.dropped || null, {
    dir: input.dir,
    allowEmpty: input.allowEmpty === true,
  }) || {
    opportunities,
    dropped: slate.dropped?.[0] || current.dropped || null,
  };
  // Confirmed seats only: research skips them, but may still finish a provisional seat's case.
  const boardSymbols = [...new Set(confirmedSeatSymbols(saved.opportunities || []))];
  const book = readBook(input.dir);
  const patch = {
    candidates: (saved.opportunities || []).map((row) => ({
      symbol: String(row.symbol || "").toUpperCase(),
      score: Number(row.score) || 0,
    })),
    occupied: occupiedSymbols(input.occupied || []),
    limit: 3,
  };
  if (input.positions !== undefined) patch.positions = input.positions;
  if (input.orders !== undefined) patch.orders = input.orders;
  writeBook(bookWithOccupied(book, patch), input.dir);
  return {
    picks: saved,
    boardSymbols,
    opportunities: saved.opportunities || [],
  };
}
