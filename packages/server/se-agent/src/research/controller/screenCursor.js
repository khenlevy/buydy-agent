import { screenWalkSymbols } from "../case/walk/screenWalk.js";
import { symbolIsOpen } from "../case/symbols.js";
import { isClosedForResearch, isCoolingDown, optionalCall, upperList } from "./storeOps.js";

/** Walk options the pass forwards to the screen walk. */
export function walkOptionsFrom(options) {
  return {
    holdings: options?.holdings,
    equityUsd: options?.equityUsd,
    indexDocs: options?.indexDocs,
    filledExchanges: options?.filledExchanges,
    buysToday: options?.buysToday,
    deployedPct: options?.deployedPct,
    maxDeployedPct: options?.maxDeployedPct,
  };
}

/**
 * First walk name off cooldown, skipping `exclude` and the slot list.
 * Index docs from the pass replace the stored screen's own.
 */
export async function suggestedSymbol(store, now, exclude, slotExclude = [], walkOptions = {}) {
  const stored = await store.latestFreshScreen(now);
  const screen = walkOptions.indexDocs?.length
    ? { ...(stored || {}), indexDocs: walkOptions.indexDocs }
    : stored;
  const blocked = await store.cooldownMap(now);
  const skip = String(exclude || "").toUpperCase();
  const slotSet = new Set(upperList(slotExclude));
  const walk = screenWalkSymbols(screen, now, null, {
    exclude: slotSet,
    holdings: walkOptions.holdings,
    equityUsd: walkOptions.equityUsd,
    filledExchanges: walkOptions.filledExchanges,
    buysToday: walkOptions.buysToday,
    deployedPct: walkOptions.deployedPct,
    maxDeployedPct: walkOptions.maxDeployedPct,
  });
  return (
    walk.find(
      (symbol) =>
        symbol && symbol !== skip && !slotSet.has(symbol) && !isCoolingDown(blocked, symbol, now)
    ) || null
  );
}

/** The first of `symbols` on an open market and off cooldown, or null. */
export async function firstOpenUnfinished(store, symbols, { skip = [], now = new Date() } = {}) {
  const skipSet = new Set(upperList(skip));
  const open = upperList(symbols).filter((sym) => !skipSet.has(sym) && symbolIsOpen(sym, now));
  if (!open.length) return null;
  const blocked = await optionalCall(store, "cooldownMap", now);
  for (const symbol of open) {
    if (!(await isClosedForResearch(store, blocked, symbol, now))) return symbol;
  }
  return null;
}

/** The next name to research: an unfinished seat whose market is open, else the screen walk. */
export async function nextFreshSymbol(
  store,
  { skip = [], slotExclude = null, provisional = [], now = new Date() } = {}
) {
  const unfinished = await firstOpenUnfinished(store, provisional, {
    skip: [...(skip || []), ...(slotExclude || [])],
    now,
  });
  if (unfinished) return unfinished;
  const screen = await optionalCall(store, "latestFreshScreen", now);
  const skipSet = new Set(upperList(skip));
  const slotSet = Array.isArray(slotExclude) ? new Set(upperList(slotExclude)) : null;
  const blocked = await optionalCall(store, "cooldownMap", now);
  for (const symbol of screenWalkSymbols(screen, now, null, {
    exclude: slotSet,
  })) {
    if (!symbol || skipSet.has(symbol)) continue;
    if (await isClosedForResearch(store, blocked, symbol, now)) continue;
    return symbol;
  }
  return null;
}

/** Board, held, working and cooling-down names a continuous run leaves out of a screen. */
export async function screenExcludeSet(store, pass, now) {
  const blocked = await optionalCall(store, "cooldownMap", now).catch(() => {
    /* without the cooldown map the screen only lists more names; claimSymbol still refuses them */
    return null;
  });
  const out = new Set(
    upperList([
      ...(pass?.boardSymbols || []),
      ...(pass?.heldSymbols || []),
      ...(pass?.workingSymbols || []),
    ])
  );
  if (blocked) {
    for (const [sym, until] of blocked.entries()) {
      if (until && new Date(until).getTime() > now.getTime()) out.add(String(sym).toUpperCase());
    }
  }
  return out;
}
