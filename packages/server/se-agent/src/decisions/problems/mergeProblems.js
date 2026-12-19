import {
  API_AUTH_PATH,
  OPEN_MARKET_PATH,
  openMarketId,
  RESEARCH_CLOSE_PATH,
  SALE_REALIZED_PATH,
  SALE_REASON_PATH,
  upper,
} from "./problemRow.js";

const RESOLVE = "resolve";
const KEEP = "keep";
const OPEN_ABSENT_SYMBOL_CAP = 8;

/**
 * Ordered resolution rules for one open row. Each returns RESOLVE, KEEP, or null (next rule).
 * Rules before the "still filed" rule close a row on direct evidence even when this pass filed it.
 */
const RESOLUTION_RULES = Object.freeze([
  ({ row, symbol, present }) =>
    row.path === OPEN_MARKET_PATH && present.has(openMarketId(symbol)) ? RESOLVE : null,
  ({ row, symbol, present }) =>
    row.path === RESEARCH_CLOSE_PATH && present.has(`${symbol}:${RESEARCH_CLOSE_PATH}`)
      ? RESOLVE
      : null,
  ({ row, symbol, present }) =>
    row.path === API_AUTH_PATH && present.has(`${API_AUTH_PATH}:${symbol}:${row.field}`)
      ? RESOLVE
      : null,
  ({ row, symbol, present }) =>
    row.decision === "sell" &&
    (row.path === SALE_REASON_PATH || row.path === SALE_REALIZED_PATH) &&
    present.has(`${symbol}:${row.path}`)
      ? RESOLVE
      : null,
  ({ row, symbol, present, collected, filed }) => {
    if (row.decision !== "order" || !collected.orderSymbols?.has(symbol)) return null;
    if (!filed) return RESOLVE;
    return present.has(`${symbol}:${row.path}`) ? KEEP : null;
  },
  ({ filed }) => (filed ? KEEP : null),
  ({ row, symbol, present, collected }) => {
    const rechecked =
      (row.decision === "buy" && collected.buySymbols.has(symbol)) ||
      (row.decision === "seat" && collected.seatSymbols.has(symbol)) ||
      (row.kind === "absent" && row.path && present.has(`${symbol}:${row.path}`));
    return rechecked ? RESOLVE : null;
  },
]);

function resolution(row, collected, incomingIds) {
  const context = {
    row,
    symbol: upper(row.symbol),
    present: collected.present,
    collected,
    filed: incomingIds.has(row.id),
  };
  for (const rule of RESOLUTION_RULES) {
    const verdict = rule(context);
    if (verdict) return verdict;
  }
  return KEEP;
}

/**
 * Keep one row per id. A repeat updates the sentence. An id that this pass re-read and did not emit is resolved.
 * Rows from `existing` that resolve are updated in place.
 * @param {Array<object>} existing
 * @param {{ incoming: Array<object>, buySymbols: Set<string>, seatSymbols: Set<string>, present: Set<string> }} collected
 * @param {string} at
 */
export function mergeDecisionProblems(existing, collected, at) {
  const byId = new Map((existing || []).map((row) => [row.id, row]));
  const incomingIds = new Set();
  for (const problem of collected.incoming || []) {
    if (!problem?.id) continue;
    incomingIds.add(problem.id);
    const prior = byId.get(problem.id);
    byId.set(problem.id, {
      ...problem,
      at: prior?.at || at,
      lastSeen: at,
      seen: (prior?.seen || 0) + 1,
      resolvedAt: null,
    });
  }
  for (const row of byId.values()) {
    if (row.resolvedAt) continue;
    if (resolution(row, collected, incomingIds) === RESOLVE) row.resolvedAt = at;
  }
  return [...byId.values()];
}

/**
 * Open absent rows grouped by path. The largest group is the next data fix.
 * @param {Array<object>} problems
 */
export function openAbsentByField(problems) {
  const groups = new Map();
  for (const row of problems || []) {
    if (row.resolvedAt || row.kind !== "absent" || !row.field) continue;
    const key = row.path || row.field;
    const group = groups.get(key) || {
      field: row.field,
      path: row.path || null,
      job: row.job || null,
      n: 0,
      symbols: [],
    };
    group.n += 1;
    if (group.symbols.length < OPEN_ABSENT_SYMBOL_CAP && !group.symbols.includes(row.symbol))
      group.symbols.push(row.symbol);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => b.n - a.n || String(a.field).localeCompare(String(b.field))
  );
}
