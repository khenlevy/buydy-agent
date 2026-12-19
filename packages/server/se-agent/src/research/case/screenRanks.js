import { finiteReading } from "../../shared/numbers.js";
import { ETF_BRIEFING } from "./briefing.js";
import { upperSymbol } from "./symbols.js";

const MAX_SCREEN_RANKS = 25;
const MAX_CURSOR_RANKS = 8000;

/** Group members and flat rows of a screen result, each with a symbol and its label. */
export function screenMembers(result) {
  const rows = [];
  for (const group of result?.groups || []) {
    const label = group.labelId || group.id || null;
    const members = group.members || group.children || [];
    for (const member of members) {
      if (!member?.symbol) continue;
      rows.push({ ...member, labelId: member.labelId || label });
    }
  }
  for (const row of result?.rows || []) {
    if (row?.symbol) rows.push(row);
  }
  return rows;
}

export function etfPercentileStanding(member) {
  const percentiles = member?.percentiles || member?.labelPercentiles || {};
  let sum = 0;
  let count = 0;
  for (const row of ETF_BRIEFING) {
    if (row.higher == null) continue;
    const value = finiteReading(percentiles[row.id]);
    if (value == null) continue;
    sum += row.higher ? value : 1 - value;
    count += 1;
  }
  return count ? Math.round((sum / count) * 1000) / 1000 : null;
}

function dcfPercentile(row) {
  const percentiles = row?.percentiles || {};
  return (
    finiteReading(percentiles.ValuationDCF_Upside) ??
    finiteReading(percentiles["valuationDCF.upsidePct"])
  );
}

export function compareScreenRanks(a, b) {
  const standing = (finiteReading(b?.standing) ?? -1) - (finiteReading(a?.standing) ?? -1);
  if (standing) return standing;
  return String(a?.symbol || "").localeCompare(String(b?.symbol || ""));
}

/** First row per symbol, in the given order, up to `limit` rows. */
function firstRowPerSymbol(rows, limit = Number.POSITIVE_INFINITY) {
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    if (!row.symbol || seen.has(row.symbol)) continue;
    seen.add(row.symbol);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

export function screenRanks(result) {
  const companies = Array.isArray(result?.companies) ? result.companies : [];
  const source = companies.length
    ? companies.map((row) => ({
        symbol: upperSymbol(row?.symbol),
        standing: finiteReading(row?.opportunityScore),
        dcf: dcfPercentile(row),
      }))
    : screenMembers(result).map((member) => ({
        symbol: upperSymbol(member.symbol),
        standing: etfPercentileStanding(member),
        dcf: null,
      }));
  return firstRowPerSymbol(source).sort(compareScreenRanks).slice(0, MAX_SCREEN_RANKS);
}

/** The screen's own full rank order when it sent one, else the top screen ranks. */
export function cursorRanks(result) {
  const provided = Array.isArray(result?.rankOrder) ? result.rankOrder : [];
  const rows = provided.map((row) => ({
    symbol: upperSymbol(row?.symbol),
    standing: finiteReading(row?.standing),
    dcf: finiteReading(row?.dcf),
  }));
  const unique = firstRowPerSymbol(rows, MAX_CURSOR_RANKS);
  return unique.length ? unique : screenRanks(result);
}

/** "SYM standing" for the first six ranks, comma separated. */
export function percentileOrderText(ranks) {
  return ranks
    .slice(0, 6)
    .map((row) => (row.standing == null ? row.symbol : `${row.symbol} ${row.standing}`))
    .join(", ");
}
