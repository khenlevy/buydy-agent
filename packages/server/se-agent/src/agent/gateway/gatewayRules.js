import {
  caseWasResearched,
  hasOpenStockExchange,
  isComparisonScreen,
  isEtfFindings,
  nextResearchAction,
  orderedScreenSymbols,
} from "../../research/researchCase.js";
import { nextFreshSymbol, screenWalkSymbols } from "../../research/researchController.js";
import { symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { isReadinessBrokerTool } from "../../decisions/readinessCallTool.js";
import { blockedReceipt, cachedBlockedReceipt, differentScreen } from "./gatewayReceipts.js";

const SCAN_TOOLS = new Set([
  "search_stocks_and_universe",
  "screen_stocks_heatmap",
  "screen_etf_heatmap",
  "screen_etfs",
]);

/** Catalog, memory and view tools that wander away from an open case. */
const WANDER_TOOLS = new Set([
  "ask_buydy_interface",
  "get_metric_and_view_catalog",
  "list_views",
  "get_trader_memory",
  "get_trader_journal",
  "evaluate_goal",
  "save_research",
  "create_view",
  "get_market_indexes_status",
]);

export async function readOpenCase(store) {
  return typeof store.getOpenCase === "function" ? store.getOpenCase() : null;
}

/** Board, held and working symbols: names the walk must not open again. */
export function passSlotExclusions(pass) {
  return [
    ...(pass?.boardSymbols || []),
    ...(pass?.heldSymbols || []),
    ...(pass?.workingSymbols || []),
  ];
}

/** The open case and the next fresh symbol, skipping seated names and `extra`. */
export async function researchTarget(store, pass, extra = [], now = new Date()) {
  const open = await readOpenCase(store);
  const slotExclude = passSlotExclusions(pass);
  const skip = [...slotExclude, ...(extra || [])];
  if (open?.symbol) skip.push(open.symbol);
  const next = await nextFreshSymbol(store, {
    skip,
    slotExclude,
    provisional: pass?.provisionalSymbols,
    fullExchanges: pass?.fullExchanges,
    book: pass,
    now,
  });
  const researched = Boolean(
    open && ((open.callsUsed || 0) > 0 || Object.keys(open.findings || {}).length > 0)
  );
  return { open, next, researched };
}

/** A readiness pass reads the account, the session and the assessment only. */
export function readinessReceipt(pass, name) {
  if (!pass?.readinessSymbol || isReadinessBrokerTool(name)) return null;
  return blockedReceipt(
    pass.readinessSymbol,
    `This pass checks whether ${pass.readinessSymbol} can be added. Read the account, the session, and assess_trade_decision. Do not open another name.`
  );
}

/** True when this exact call was already shown this pass, or ended the previous pass. */
export async function isRepeatedCall(store, pass, fp) {
  const cursor = typeof store.getCursor === "function" ? await store.getCursor() : null;
  return pass?.delivered?.has(fp) || (cursor?.endedFingerprint && cursor.endedFingerprint === fp);
}

/** No new search while a researched case is open (a comparison screen is allowed). */
export async function scanWhileResearchedReceipt(store, name, input) {
  if (!SCAN_TOOLS.has(name)) return null;
  const open = await readOpenCase(store);
  if (
    !open ||
    !caseWasResearched(open) ||
    (name === "screen_stocks_heatmap" && isComparisonScreen(input))
  ) {
    return null;
  }
  return blockedReceipt(
    open.symbol,
    `Close ${open.symbol} before another search. Reason from the numbers on the case and from every Gap in the receipt. A gap is not a win and not a loss. Repeat each gap in the close and say whether this name still ranks. A missing filing does not erase the numbers.`
  );
}

/** Catalog and memory tools wait until the researched case is closed. */
export async function wanderReceipt(store, name) {
  if (!WANDER_TOOLS.has(name)) return null;
  const open = await readOpenCase(store);
  if (!open || !caseWasResearched(open)) return null;
  return blockedReceipt(open.symbol, nextResearchAction(open));
}

function slotReceipt(symbol, want, leader) {
  return blockedReceipt(
    symbol,
    leader
      ? `${want} is already on the board or held. Research ${leader} first.`
      : `${want} is already on the board or held. Call screen_stocks_heatmap to scan live open markets first.`,
    leader || null,
    leader ? null : "screen_stocks_heatmap"
  );
}

/** Run-until-stop with a live market: a screen must exist and the name must be on an open venue. */
function liveMarketReceipt({ symbol, want, leader, screen, now }) {
  if (!screen) {
    return blockedReceipt(
      symbol,
      "No fresh screen has run yet on this pass. Call screen_stocks_heatmap first so open markets are ranked and walked.",
      null,
      "screen_stocks_heatmap"
    );
  }
  const wantSession = symbolExchangeSession(want, now);
  if (wantSession.known && wantSession.isOpen === true) return null;
  return blockedReceipt(
    symbol,
    leader
      ? `${want} is closed right now while live markets are open. Research ${leader} first.`
      : `${want} is closed right now while live markets are open. Call screen_stocks_heatmap with another viewId or open-market filters.`,
    leader || null,
    leader ? null : "screen_stocks_heatmap"
  );
}

/** The batch leader is researched before another name from the same screen. */
function batchOrderReceipt({ symbol, want, leader, full, batch }) {
  if (!leader || leader === want) return null;
  if (full.includes(want) && !batch.includes(want)) {
    return blockedReceipt(
      symbol,
      `${want} is outside the open batch. Research ${leader} first.`,
      leader
    );
  }
  if (batch.includes(want)) {
    return blockedReceipt(
      symbol,
      `${leader} is next in the open batch. Research ${leader} first.`,
      leader
    );
  }
  return null;
}

/**
 * A new deep dive (no researched case open) follows the walk: never a seated name,
 * never a closed venue while a live market trades, and the batch leader first.
 */
export async function deepDiveOrderReceipt({ store, name, symbol, openCase, pass, now }) {
  if (name !== "get_company_deep_dive" || !symbol || (openCase && caseWasResearched(openCase))) {
    return null;
  }
  const slotExclude = passSlotExclusions(pass);
  const slotSet = new Set(
    slotExclude.map((item) => String(item || "").toUpperCase()).filter(Boolean)
  );
  const leader = await nextFreshSymbol(store, {
    skip: slotExclude,
    slotExclude,
    provisional: pass?.provisionalSymbols,
    fullExchanges: pass?.fullExchanges,
    book: pass,
    now,
  });
  const screen =
    typeof store.latestFreshScreen === "function" ? await store.latestFreshScreen(now) : null;
  const full = orderedScreenSymbols(screen);
  const batch = screenWalkSymbols(screen, now, null, { exclude: slotExclude });
  const want = String(symbol || "").toUpperCase();
  if (slotSet.has(want)) return slotReceipt(symbol, want, leader);
  if (pass?.untilStop && hasOpenStockExchange(now)) {
    const live = liveMarketReceipt({ symbol, want, leader, screen, now });
    if (live) return live;
  }
  return batchOrderReceipt({ symbol, want, leader, full, batch });
}

/** A fund case has no stock deep dive or stock peer table. */
export function fundCaseReceipt(openCase, name) {
  if (
    !openCase ||
    !isEtfFindings(openCase.findings) ||
    (name !== "get_company_deep_dive" && name !== "get_metric_peer_evidence")
  ) {
    return null;
  }
  return blockedReceipt(
    openCase.symbol,
    `${openCase.symbol} is a fund. Reason from the raw values and label percentiles on the case. A label percentile follows the raw value. Repeat every Gap and close. A stock DCF does not apply.`
  );
}

/** A peer percentile already stored on the open case is not fetched again. */
export async function storedPeerReadingReceipt(store, name, input) {
  if (name !== "get_metric_peer_evidence") return null;
  const open = await readOpenCase(store);
  const metric = String(input?.metric || "");
  const groupBy = input?.groupBy === "industry" ? "industry" : "sector";
  const reading = open?.findings?.[`${groupBy}:${metric}`];
  const value = Number(reading?.value);
  if (!metric || !Number.isFinite(value)) return null;
  return cachedBlockedReceipt(
    open?.symbol || null,
    `${metric} already has a ${groupBy} percentile of ${value} on ${open.symbol}. Higher is a better standing. Reason from that percentile and close the case.`
  );
}

/**
 * A repeated call: a symbol-less search points at the next name, a repeated deep dive moves on,
 * and any other repeat ends the pass (END_PASS is for the controller, not the model).
 */
export async function repeatedCallVerdict({ store, name, symbol, pass, fp, now }) {
  if (!symbol) {
    const { open, next, researched } = await researchTarget(store, pass, [], now);
    const target = open?.symbol && !researched ? open.symbol : next;
    return blockedReceipt(
      open?.symbol || null,
      target ? `That search is already saved. Research ${target}.` : differentScreen(null, null),
      target || null,
      target ? null : "screen_stocks_heatmap"
    );
  }
  if (name === "get_company_deep_dive") {
    const { next } = await researchTarget(store, pass, [symbol], now);
    return blockedReceipt(
      symbol,
      next
        ? `${symbol} was already read. Research ${next}.`
        : differentScreen(symbol, "already read"),
      next || null,
      next ? null : "screen_stocks_heatmap"
    );
  }
  const existing = await store.findEvidence(fp);
  return {
    action: "END_PASS",
    reason: "REPEATED_EVIDENCE",
    details: {
      tool: name,
      fingerprint: fp,
      symbol: existing?.symbol || symbol,
      state: existing?.state || null,
      summary: existing?.summary || null,
    },
  };
}
