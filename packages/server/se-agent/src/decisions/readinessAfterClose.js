import { clearsBuyQualityBar } from "./buyQualityBar.js";

/**
 * Choose one readiness pass for the best seated name that can be bought now.
 * Closed and unknown venues do not block a lower score whose session is open.
 * A name skipped because its market was shut is offered once when that session opens.
 * Scheduling the pass keeps it pending. It is spent only after assess while the session is open,
 * or after a skip, hold, or place while that session is still open.
 * A pass that ends without that live check, or that finds the venue shut, stores session_closed.
 * One unfinished retry is allowed while the venue stays open.
 *
 * @param {{
 *   slate?: Array<{ symbol?: string, type?: string, score?: number }>,
 *   closedSymbol?: string,
 *   sessionFor?: (symbol: string) => { known?: boolean, isOpen?: boolean | null },
 *   screenLeader?: string,
 *   haltActive?: boolean,
 *   previousFocus?: string,
 *   lastOffer?: { symbol?: string, status?: string } | null,
 *   heldSymbols?: Iterable<string>,
 *   workingSymbols?: Iterable<string>,
 * }} input
 */
export function readinessAfterClose(input = {}) {
  const closedSymbol = upper(input.closedSymbol);
  const screenLeader = upper(input.screenLeader);
  const lastOffer = normalizeOffer(input.lastOffer);
  const keep = lastOffer;
  const excluded = new Set(
    [
      ...Array.from(input.heldSymbols || [], upper),
      ...Array.from(input.workingSymbols || [], upper),
    ].filter(Boolean)
  );

  const scan = (reason, symbol = "", offer = keep) => ({
    mode: "scan",
    symbol,
    reason,
    nextFocus: "",
    lastOffer: offer,
  });

  if (input.haltActive) return scan("halt");
  if (typeof input.sessionFor !== "function") return scan("no_session");

  const rawSlate = Array.isArray(input.slate) ? input.slate : [];
  const slate = excluded.size
    ? rawSlate.filter((item) => !excluded.has(upper(item?.symbol)))
    : rawSlate;
  const stock = openPick(slate, "stock", input.sessionFor, screenLeader, lastOffer);
  const etf = openPick(slate, "etf", input.sessionFor, screenLeader, lastOffer);
  const blocked = [stock, etf].find((item) => item?.blocked);
  const ready = [stock, etf].filter((item) => item?.row && !item.blocked).map((item) => item.row);
  ready.sort(
    (a, b) =>
      b.score - a.score || (a.symbol === closedSymbol ? -1 : b.symbol === closedSymbol ? 1 : 0)
  );
  const pick = ready[0] || null;

  if (!pick) {
    const waiting = [
      closedWatch(slate, "stock", input.sessionFor),
      closedWatch(slate, "etf", input.sessionFor),
    ]
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)[0];
    if (waiting) {
      return scan("session_closed", waiting.symbol, {
        symbol: waiting.symbol,
        status: "session_closed",
      });
    }
    if (blocked?.blocked) return scan(blocked.blocked, blocked.row?.symbol || "");
    return scan("none");
  }

  const symbol = pick.symbol;
  if (lastOffer?.symbol === symbol && lastOffer.status === "offered") {
    return scan("already_offered", symbol, { symbol, status: "offered", attempts: 0 });
  }

  const attempts =
    lastOffer?.symbol === symbol && lastOffer.status === "pending" ? lastOffer.attempts : 0;
  const noun = pick.type === "etf" ? "funds" : "stocks";
  return {
    mode: "size",
    symbol,
    reason: "ahead_and_open",
    lastOffer: { symbol, status: "pending", attempts },
    nextFocus: `READINESS ${symbol}. It leads the seated ${noun} whose markets are open. Read get_broker_account_and_positions, then get_exchange_session, then assess_trade_decision. Do not open another name this pass. If the assess is not ok, record one skip and stop.`,
  };
}

/**
 * Settle the readiness pass that just finished.
 * The offer stays pending until assess, skip, hold, or place happens while the session is open.
 *
 * @param {{
 *   previousFocus?: string,
 *   lastOffer?: { symbol?: string, status?: string, attempts?: number } | null,
 *   session?: { known?: boolean, isOpen?: boolean | null },
 *   assessed?: boolean,
 *   intentType?: string,
 *   passFinished?: boolean,
 * }} input
 */
const READINESS_FOCUS = /^READINESS\s+([A-Z0-9.]{1,16})(?=\.\s|$)/;

/**
 * The symbol named by a `READINESS SYMBOL` focus line.
 *
 * @param {string} [nextFocus]
 */
export function readinessSymbol(nextFocus) {
  return String(nextFocus || "").match(READINESS_FOCUS)?.[1] || null;
}

export function settleReadinessPass(input = {}) {
  const symbol = readinessSymbol(input.previousFocus);
  const lastOffer = normalizeOffer(input.lastOffer);
  if (!symbol) return lastOffer;
  const open = Boolean(input.session?.known && input.session.isOpen === true);
  const intent = String(input.intentType || "");
  const decided = intent === "skip" || intent === "hold" || intent === "place";
  if (open && (input.assessed === true || decided)) {
    return { symbol, status: "offered", attempts: 0 };
  }
  if (!open) return { symbol, status: "session_closed", attempts: 0 };
  if (!input.passFinished) {
    return lastOffer?.symbol === symbol ? lastOffer : { symbol, status: "pending", attempts: 0 };
  }
  const attempts = (lastOffer?.symbol === symbol ? lastOffer.attempts : 0) + 1;
  if (attempts >= 2) return { symbol, status: "offered", attempts };
  return { symbol, status: "pending", attempts };
}

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

export function normalizeReadinessOffer(value) {
  if (!value || typeof value !== "object") return null;
  const symbol = upper(value.symbol);
  const status =
    value.status === "session_closed" || value.status === "offered" || value.status === "pending"
      ? value.status
      : "";
  if (!symbol || !status) return null;
  return { symbol, status, attempts: value.attempts === 1 ? 1 : 0 };
}

const normalizeOffer = normalizeReadinessOffer;

function sessionKind(session) {
  if (!session?.known) return "unknown";
  if (session.isOpen === true) return "open";
  if (session.isOpen === false) return "closed";
  return "unknown";
}

function rowsOf(slate, type) {
  return slate
    .filter((item) => (item?.type === "etf" ? "etf" : "stock") === type)
    .map((item) => ({
      symbol: upper(item?.symbol),
      type,
      score: Number(item?.score) || 0,
      dcfQuality: item?.dcfQuality || null,
      etfLabel: item?.etfLabel || null,
      cashQuality: item?.cashQuality || null,
      signs: item?.signs && typeof item.signs === "object" ? item.signs : {},
    }))
    .filter((item) => item.symbol)
    .sort((a, b) => b.score - a.score);
}

function openPick(slate, type, sessionFor, screenLeader, lastOffer) {
  const open = rowsOf(slate, type).filter((row) => sessionKind(sessionFor(row.symbol)) === "open");
  if (!open.length) return null;
  const cleared = open.filter((row) => clearsBuyQualityBar(row));
  if (!cleared.length) return { blocked: "quality_bar", row: open[0] };
  if (cleared.length === 1) {
    const only = cleared[0];
    const remembered =
      lastOffer?.symbol === only.symbol &&
      (lastOffer.status === "session_closed" ||
        lastOffer.status === "offered" ||
        lastOffer.status === "pending");
    const aheadOnReadings = only.score > 0;
    if (only.symbol !== screenLeader && !remembered && !aheadOnReadings) return null;
    if (only.score < 0) return { blocked: "behind", row: only };
    return { row: only };
  }
  if (cleared[0].score < 0) return { blocked: "behind", row: cleared[0] };
  if (cleared[0].score === cleared[1].score) return { blocked: "tie", row: cleared[0] };
  return { row: cleared[0] };
}

function closedWatch(slate, type, sessionFor) {
  const known = rowsOf(slate, type).filter(
    (row) => sessionKind(sessionFor(row.symbol)) !== "unknown"
  );
  if (!known.length) return null;
  const best = known[0];
  if (sessionKind(sessionFor(best.symbol)) !== "closed") return null;
  if (best.score < 0) return null;
  if (known.length > 1 && best.score === known[1].score) return null;
  return best;
}
