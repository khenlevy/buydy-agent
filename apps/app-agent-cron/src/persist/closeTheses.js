import { listJournalEntries, recordPostSaleCooldown, upsertTraderThesis } from "@buydy/se-agent";

function upper(value) {
  return String(value || "").toUpperCase();
}

function finite(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Newest SELL fill on the symbol: `{ native, usd }` prices, or null. `native` is the
 * listing-currency price; a fill with no local price only has one for a USD listing.
 */
function lastSellFill(fills, symbol, currency) {
  const rows = (Array.isArray(fills) ? fills : []).filter(
    (row) => upper(row?.buydySymbol) === symbol && upper(row?.side) === "SELL"
  );
  const last = rows.at(-1);
  if (!last) return null;
  const usd = finite(last.limitPrice);
  return {
    native: finite(last.localPrice) ?? (currency === "USD" ? usd : null),
    usd,
  };
}

/** Within 1.5% at or past the level, in the units both sides share. */
function crossed(price, level, below) {
  if (price == null || level == null) return false;
  return below ? price <= level * 1.015 : price >= level * 0.985;
}

/**
 * Why IBKR closed a position the code did not sell: the bracket stop, the bracket target,
 * or neither (manual close, corporate action) as `broker_exit`.
 *
 * @param {object} payload open thesis payload
 * @param {object[]} fills broker fills
 * @param {string} symbol
 */
export function inferBrokerExitReason(payload = {}, fills = [], symbol = "") {
  const fill = lastSellFill(fills, upper(symbol), upper(payload.priceCurrency || "USD"));
  if (!fill) return "broker_exit";
  const nativeStop = finite(payload.brokerStopLossPrice);
  const nativeTarget = finite(payload.brokerTakeProfitPrice);
  const usdStop = finite(payload.plannedStopLoss);
  const usdTarget = finite(payload.plannedTakeProfit);
  if (crossed(fill.native, nativeStop, true) || crossed(fill.usd, usdStop, true)) {
    return "stop_loss_breached";
  }
  if (crossed(fill.native, nativeTarget, false) || crossed(fill.usd, usdTarget, false)) {
    return "take_profit_reached";
  }
  return "broker_exit";
}

const REASON_TEXT = Object.freeze({
  stop_loss_breached: "IBKR bracket stop filled",
  take_profit_reached: "IBKR bracket target filled",
  broker_exit: "position closed at IBKR without a code sell",
});

/** The thesis still describing a held position: open, or an exit the code sent and nobody closed. */
async function activeThesis(symbol, journalOpts, list) {
  const rows = await list({
    ...journalOpts,
    kinds: ["thesis"],
    symbol,
    limit: 5,
  });
  return (
    rows.find((row) => row.payload?.status === "open") ||
    rows.find(
      (row) =>
        row.payload?.status === "invalidated" && row.payload?.exitOrderAt && !row.payload?.closedAt
    ) ||
    null
  );
}

/**
 * A verified close (a held symbol gone from the book) settles its thesis:
 * - an exit the code sent gets `closedAt`;
 * - an open thesis was closed by IBKR (bracket stop or target, or by hand): it becomes a
 *   SELL thesis with the inferred reason, and the 120-hour re-buy cooldown starts, which the
 *   code sell path writes for its own exits but a broker exit never did.
 * Runs before `readCloseContext`, so the outcome links the right exit reason. Best-effort per symbol.
 *
 * @param {Array<{ buydySymbol: string }>} closed
 * @param {object[]} fills
 * @param {{ userId: string, getDb?: Function }} journalOpts
 * @param {{ now?: Date, list?: Function, upsert?: Function, cooldown?: Function }} [deps]
 */
export async function settleClosedTheses(closed, fills, journalOpts, deps = {}) {
  const now = deps.now instanceof Date ? deps.now : new Date();
  const list = deps.list || listJournalEntries;
  const upsert = deps.upsert || upsertTraderThesis;
  const cooldown = deps.cooldown || recordPostSaleCooldown;
  const settled = [];
  for (const outcome of closed || []) {
    const symbol = upper(outcome?.buydySymbol);
    if (!symbol) continue;
    try {
      const thesis = await activeThesis(symbol, journalOpts, list);
      if (!thesis) {
        settled.push({ symbol, result: "no_agent_thesis" });
        continue;
      }
      const payload = thesis.payload || {};
      if (payload.status === "invalidated") {
        await upsert(
          {
            buydySymbol: symbol,
            side: "SELL",
            status: "invalidated",
            closedAt: now.toISOString(),
          },
          journalOpts
        );
        settled.push({
          symbol,
          result: "code_exit_closed",
          reason: payload.exitReason || null,
        });
        continue;
      }
      const reason = inferBrokerExitReason(payload, fills, symbol);
      await upsert(
        {
          buydySymbol: symbol,
          side: "SELL",
          status: "invalidated",
          reasonCodes: [reason],
          oneLiner: `SELL ${symbol}: ${REASON_TEXT[reason]}.`,
          exitReason: reason,
          exitOrderAt: now.toISOString(),
          closedAt: now.toISOString(),
        },
        journalOpts
      );
      await cooldown({ symbol, soldAt: now, exitReason: reason });
      settled.push({ symbol, result: "broker_exit_closed", reason });
    } catch (error) {
      settled.push({
        symbol,
        result: "settle_failed",
        error: error?.message || String(error),
      });
    }
  }
  return settled;
}
