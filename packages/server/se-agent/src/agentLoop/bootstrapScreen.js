import {
  STOCK_HEATMAP_DEFIANT_LOSERS_VIEW_ID,
  STOCK_HEATMAP_EX_US_BANKS_VIEW_ID,
  STOCK_HEATMAP_TOP_LOSERS_VIEW_ID,
} from "@buydy/iso-business-types";

export const DEFAULT_BOOTSTRAP_KEY = "__default__";

export const BOOTSTRAP_VIEW_SEQUENCE = Object.freeze([
  DEFAULT_BOOTSTRAP_KEY,
  STOCK_HEATMAP_DEFIANT_LOSERS_VIEW_ID,
  STOCK_HEATMAP_TOP_LOSERS_VIEW_ID,
  STOCK_HEATMAP_EX_US_BANKS_VIEW_ID,
]);

/** Symbols this pass already screened and ranked: full screens, then the open-market walk cache. */
export function screenedSymbols(run) {
  // A partial (page-capped) screen is a symbol-ordered slice, not a ranking: never a lead.
  const own = (run.stockScreens || [])
    .filter((screen) => !screen.partial)
    .flatMap((screen) => screen.symbols || []);
  const walk = (run.market?.screenCache?.rows || []).map((row) => row?.symbol);
  return [...own, ...walk].filter(Boolean);
}

/** True when at least one non-partial screen or walk-cache candidate has not been deep-dived yet. */
export function hasUnvisitedScreenSymbol(run) {
  const visited = run.bootstrapDeepDives;
  return screenedSymbols(run).some(
    (sym) => sym && !(visited instanceof Set && visited.has(String(sym).toUpperCase()))
  );
}

/** True when at least one whole-market bootstrap view has not yet been injected in this epoch. */
export function hasNextBootstrapView(run) {
  const tried = run.bootstrapScreenViews;
  if (!(tried instanceof Set)) {
    return !run.bootstrapScreenInjected || BOOTSTRAP_VIEW_SEQUENCE.length > 1;
  }
  return BOOTSTRAP_VIEW_SEQUENCE.some((key) => !tried.has(key));
}

/** Pick and record the next bootstrap screen input (`{}` first, then alternate built-in views). */
export function claimNextBootstrapScreenInput(run) {
  if (!(run.bootstrapScreenViews instanceof Set)) {
    run.bootstrapScreenViews = new Set();
    if (run.bootstrapScreenInjected) run.bootstrapScreenViews.add(DEFAULT_BOOTSTRAP_KEY);
  }
  const nextKey = BOOTSTRAP_VIEW_SEQUENCE.find((key) => !run.bootstrapScreenViews.has(key));
  if (!nextKey) return null;
  run.bootstrapScreenViews.add(nextKey);
  return nextKey === DEFAULT_BOOTSTRAP_KEY ? {} : { viewId: nextKey };
}

/** Allow the next bootstrap screen view after the current screen's batch is exhausted. */
export function advanceBootstrapScreen(run) {
  if (!run.bootstrapScreenInjected) return;
  if (!(run.bootstrapScreenViews instanceof Set)) {
    run.bootstrapScreenViews = new Set([DEFAULT_BOOTSTRAP_KEY]);
  }
  run.bootstrapScreenInjected = false;
}

/** Full bootstrap reset when a 20-step window rolls or a live exchange opens. */
export function resetBootstrapState(run) {
  run.bootstrapScreenInjected = false;
  if (run.bootstrapScreenViews instanceof Set) run.bootstrapScreenViews.clear();
  if (run.bootstrapDeepDives instanceof Set) run.bootstrapDeepDives.clear();
  run.callToolStall = { count: 0, fingerprint: "" };
}
