import { unbuyableSymbols } from "../../decisions/unbuyable.js";
import { budgetStatus, caseWasResearched, deferCase } from "../case/caseLifecycle.js";
import { RESEARCH_BUDGET } from "../case/researchConstants.js";
import { symbolIsOpen } from "../case/symbols.js";
import { clearsBuyQualityBar } from "../../decisions/buyQualityBar.js";
import { caseToOpportunity } from "../../journal/slate/caseOpportunity.js";
import { isScreenTool } from "../case/toolKinds.js";
import { refreshScreenSummary } from "../case/walk/screenSession.js";
import { budgetReasonText, releaseClosedVenueForLiveMarket } from "./closeResearch.js";
import { buyDiscoveryClosed } from "../case/walk/screenWalk.js";
import {
  firstOpenUnfinished,
  screenReuseFloor,
  screenSectorRows,
  suggestedSymbol,
  walkOptionsFrom,
} from "./screenCursor.js";
import {
  emptyRelease,
  optionalCall,
  persistClose,
  saveHydratedCase,
  unwrap,
  upperList,
} from "./storeOps.js";

/** Defer text when a researched case starts a pass over budget, first match wins. */
const BEGIN_DEFER_REASONS = Object.freeze([
  ["open_scan_budget", "Open-market scan time for this name is used"],
  ["time_budget", "Research time budget exhausted"],
  ["call_budget", "Research call budget exhausted"],
]);
const BEGIN_DEFER_FALLBACK = "Two passes were used and the case was not closed";
const BEGIN_DEFER_CODES = new Set(BEGIN_DEFER_REASONS.map(([code]) => code));

function checkpointCanResume(checkpoint) {
  if (!checkpoint || checkpoint.status !== "open") return false;
  if (checkpoint.symbol) return true;
  if (checkpoint.lastTool) return true;
  return Array.isArray(checkpoint.shownFingerprints) && checkpoint.shownFingerprints.length > 0;
}

/** No case this pass: what was closed, the walk's next name, and whether the screen ran out. */
function idlePass(closed, suggestion, screenExpired) {
  return {
    case: null,
    closed,
    suggestion,
    screenExpired,
    resume: false,
    checkpoint: null,
  };
}

function startedPass(caseDoc) {
  return {
    case: caseDoc,
    closed: null,
    suggestion: null,
    resume: false,
    checkpoint: null,
  };
}

async function openPassCheckpoint(store, now, symbol) {
  await optionalCall(store, "openCheckpoint", {
    passId: `pass_${now.getTime()}`,
    symbol,
  });
}

/** An open checkpoint that still matches the open case resumes it; any other is finished. */
async function resumeCheckpoint(store, now, options, skipSet) {
  let checkpoint = await optionalCall(store, "getCheckpoint");
  if (checkpoint?.status === "open" && !checkpointCanResume(checkpoint)) {
    await optionalCall(store, "finishCheckpoint");
    checkpoint = null;
  }
  if (!checkpointCanResume(checkpoint)) return null;
  const openNow = await store.getOpenCase();
  const openSym = String(openNow?.symbol || "").toUpperCase();
  const checkpointSymbol = String(checkpoint.symbol || "").toUpperCase();
  const sameOpenCase =
    openNow &&
    !(options?.untilStop === true && openSym && skipSet.has(openSym)) &&
    (!checkpointSymbol || openSym === checkpointSymbol);
  if (!sameOpenCase) {
    await optionalCall(store, "finishCheckpoint");
    return null;
  }
  const screen = await optionalCall(store, "latestFreshScreen", now);
  const symbols = Array.isArray(screen?.symbols) ? screen.symbols : [];
  const lastSummary =
    isScreenTool(checkpoint.lastTool) && symbols.length
      ? refreshScreenSummary(checkpoint.lastSummary, screen, now)
      : checkpoint.lastSummary;
  const hydrated = await saveHydratedCase(store, openNow, options?.indexDocs, now);
  return {
    case: hydrated,
    closed: null,
    suggestion: null,
    resume: true,
    checkpoint: { ...checkpoint, lastSummary },
  };
}

/**
 * The short open-market scan budget only moves past names that do not clear the buy bar.
 * A name that clears it is a likely buy, so it keeps the full research budget: cutting it
 * short would leave a DEFERRED seat that cannot be bought.
 */
function openScanApplies(open, now) {
  if (!symbolIsOpen(open.symbol, now)) return false;
  const row = caseToOpportunity({ ...open, status: "OPEN" });
  return !(row && row.status !== "REJECTED" && clearsBuyQualityBar(row));
}

/** A researched case over its pass, time, open-scan or call budget is deferred. */
async function deferSpentCase(store, open, now, marketOpen) {
  const budget = budgetStatus(open, now, {
    sessionOpen: openScanApplies(open, now),
  });
  const passesUsed = (open.passCount || 0) >= RESEARCH_BUDGET.maxPasses;
  if (!passesUsed && !budget.reasons.some((code) => BEGIN_DEFER_CODES.has(code))) return null;
  const closed = deferCase(open, now, {
    reason: budgetReasonText(budget.reasons, BEGIN_DEFER_REASONS, BEGIN_DEFER_FALLBACK),
  });
  const written = await persistClose(store, closed, marketOpen);
  return {
    case: null,
    closed: written.closed,
    suggestion: await suggestedSymbol(store, now, written.closed.symbol),
  };
}

/** Open case after a seated-or-held name is set aside in a continuous run. */
async function openCaseOutsideSkip(store, now, marketOpen, options, skipSet) {
  const open = await store.getOpenCase();
  if (open && options?.untilStop === true && skipSet.has(String(open.symbol || "").toUpperCase())) {
    await persistClose(
      store,
      deferCase(open, now, {
        reason: "Symbol is already seated or held",
        cooldownMs: 0,
      }),
      marketOpen
    );
    return null;
  }
  return open;
}

/** An unfinished board seat on an open market, unless today's buys or cash are used up. */
async function unfinishedSeat(store, now, options) {
  if (buyDiscoveryClosed(options)) return null;
  const screen = await optionalCall(store, "latestFreshScreen", now);
  const rows = [...screenSectorRows(screen), ...(options?.indexDocs || [])];
  const book = {
    sectorHoldings: options?.holdings,
    equityUsd: options?.equityUsd,
    canTradeSymbol: options?.canTradeSymbol,
  };
  return firstOpenUnfinished(store, options?.provisionalSymbols, {
    skip: [...(options?.skipSymbols || []), ...unbuyableSymbols(rows, book)],
    now,
  });
}

/** Claim an unfinished seat, else the walk's next name, when no case is open; release an unresearched other name. */
async function claimFreshCase(store, open, now, marketOpen, options) {
  const continuing = open && caseWasResearched(open);
  if (!continuing) {
    await optionalCall(store, "setCursor", {
      screenValidAfter: screenReuseFloor(now).toISOString(),
      nextSymbol: null,
    });
  }
  const freshNext = continuing
    ? null
    : (await unfinishedSeat(store, now, options)) ||
      (await suggestedSymbol(
        store,
        now,
        null,
        options?.skipSymbols || [],
        walkOptionsFrom(options)
      ));
  let released = null;
  let current = open;
  if (current && !caseWasResearched(current) && current.symbol !== freshNext) {
    released = await persistClose(store, emptyRelease(current, now), marketOpen);
    current = null;
  }
  if (!current && freshNext) {
    const claimed = await store.claimSymbol(freshNext, now, true);
    if (claimed.ok) current = claimed.case;
    await optionalCall(store, "setCursor", { nextSymbol: freshNext });
  }
  return { open: current, freshNext, released };
}

export async function beginResearchPass(store, now = new Date(), marketOpen = null, options = {}) {
  await releaseClosedVenueForLiveMarket(store, now);
  const skipSet = new Set(upperList(options?.skipSymbols));
  const resumed = await resumeCheckpoint(store, now, options, skipSet);
  if (resumed) return resumed;

  const initial = await openCaseOutsideSkip(store, now, marketOpen, options, skipSet);
  const { open, freshNext, released } = await claimFreshCase(
    store,
    initial,
    now,
    marketOpen,
    options
  );
  if (!open) {
    return idlePass(released?.closed || null, freshNext, !freshNext);
  }
  if (!caseWasResearched(open) && freshNext && open.symbol === freshNext) {
    await openPassCheckpoint(store, now, open.symbol);
    return startedPass(await saveHydratedCase(store, open, options?.indexDocs, now));
  }
  if (!caseWasResearched(open)) {
    const written = await persistClose(store, emptyRelease(open, now), marketOpen);
    return idlePass(written.closed, null, true);
  }
  if (options?.untilStop !== true) {
    const deferred = await deferSpentCase(store, open, now, marketOpen);
    if (deferred) return deferred;
  }
  const bumped = unwrap(await store.bumpPass()) || {
    ...open,
    passCount: (open.passCount || 0) + 1,
  };
  await openPassCheckpoint(store, now, bumped.symbol);
  return startedPass(bumped);
}
