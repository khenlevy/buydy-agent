import { knownSector } from "../../decisions/concentration.js";
import { sectorIsCapped } from "@buydy/se-agent-gateway";
import { screenWalkSymbols } from "../case/walk/screenWalk.js";
import { symbolIsOpen } from "../case/symbols.js";
import { openExchangesByClose } from "@buydy/iso-opening-hours";
import { RESEARCH_BUDGET } from "../case/researchConstants.js";
import { symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { isClosedForResearch, isCoolingDown, optionalCall, upperList } from "./storeOps.js";

const SCREEN_FLOOR_STEP_MS = 5 * 60 * 1000;

function openMarkets(at) {
  return new Set(openExchangesByClose(at).map((venue) => venue.exchange));
}

/**
 * Oldest screen a new pass may reuse: up to 30 minutes back, and never from before the last market
 * opened (a screen adds names from the markets open when it ran). Every pass used to
 * start from new screens: 164 of 390 minutes on 2026-12-31 went to downloading the same four.
 */
export function screenReuseFloor(now = new Date()) {
  const current = [...openMarkets(now)];
  const oldest = now.getTime() - RESEARCH_BUDGET.screenReuseMs;
  let floor = now.getTime();
  while (floor > oldest) {
    const earlier = Math.max(oldest, floor - SCREEN_FLOOR_STEP_MS);
    const before = openMarkets(new Date(earlier));
    if (current.some((exchange) => !before.has(exchange))) break;
    floor = earlier;
  }
  return new Date(floor);
}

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

/** A saved screen's stocks with their sector, from `symbolsBySector` and any triage rows kept. */
export function screenSectorRows(screen) {
  const listed = Object.entries(screen?.symbolsBySector || {}).flatMap(([sector, symbols]) =>
    (symbols || []).map((symbol) => ({ symbol, sector }))
  );
  return [...(screen?.triageRows || []), ...listed];
}

/**
 * Stocks the buy check would refuse for their sector: it is already at the book's cap, or the
 * listing is unclassified. A row that names no sector is kept, and so is every name when the held sectors are unknown.
 *
 * @param {Array<{ symbol?: string, sector?: string|null }>} rows screen triage rows or index docs
 * @param {{ sectorHoldings?: object[], equityUsd?: number|null }} [book]
 * @returns {Set<string>}
 */
export function fullSectorSymbols(rows, book = {}) {
  const out = new Set();
  const capped = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const sector = String(row?.sector || "").trim();
    if (!sector || !row.symbol || row.type === "etf") continue;
    if (!knownSector(sector)) {
      out.add(String(row.symbol).toUpperCase());
      continue;
    }
    if (!book?.sectorHoldings?.length) continue;
    if (!capped.has(sector)) {
      capped.set(sector, sectorIsCapped(book.sectorHoldings, sector, book.equityUsd));
    }
    if (capped.get(sector)) out.add(String(row.symbol).toUpperCase());
  }
  return out;
}

/** True when the symbol trades on an exchange that has used all of today's buys. */
export function onFullExchange(symbol, fullExchanges, now = new Date()) {
  if (!fullExchanges?.length) return false;
  const exchange = String(symbolExchangeSession(symbol, now).exchange || "").toUpperCase();
  return Boolean(exchange) && fullExchanges.includes(exchange);
}

/** The next name to research: an unfinished seat whose market is open, else the screen walk. */
export async function nextFreshSymbol(
  store,
  {
    skip = [],
    slotExclude = null,
    provisional = [],
    fullExchanges = [],
    book = null,
    now = new Date(),
  } = {}
) {
  const screen = await optionalCall(store, "latestFreshScreen", now);
  const fullSectors = fullSectorSymbols(screenSectorRows(screen), book || {});
  // A name on an exchange or in a sector that is full today cannot be bought: do not research it.
  const buyable = (symbols) =>
    (symbols || []).filter(
      (symbol) =>
        !fullSectors.has(String(symbol || "").toUpperCase()) &&
        !onFullExchange(symbol, fullExchanges, now)
    );
  const unfinished = await firstOpenUnfinished(store, buyable(provisional), {
    skip: [...(skip || []), ...(slotExclude || [])],
    now,
  });
  if (unfinished) return unfinished;
  const skipSet = new Set(upperList(skip));
  const slotSet = Array.isArray(slotExclude) ? new Set(upperList(slotExclude)) : null;
  const blocked = await optionalCall(store, "cooldownMap", now);
  for (const symbol of buyable(screenWalkSymbols(screen, now, null, { exclude: slotSet }))) {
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
