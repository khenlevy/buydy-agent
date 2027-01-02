import logger from "@buydy/se-logger";
import { ibkrError } from "../shared/ibkrError.js";
import { mapIbkrTradeToFill } from "../mapIbkrTradeFill.js";
import {
  isWorkingOpenOrder,
  mapIbkrOpenOrderRow,
  mapIbkrPositionRow,
  positionNeedsLedgerFx,
} from "./mapIbkrPortfolioRows.js";

/** Wait before the second orders read while the gateway loads the order book. */
const ORDERS_SETTLE_MS = 750;

/** `/iserver/account/trades` serves at most this many days back; a larger `days` is cut to it. */
const IBKR_TRADES_MAX_DAYS = 7;

/**
 * Account summary, positions, open orders and fills (all read-only, short-cached).
 *
 * @param {object} ctx adapter context built by `createIbkrBrokerAdapter`
 */
export function createPortfolioReads(ctx) {
  const { accountId, tradingMode, circuit, primer, fx, readCache, conidToSymbol } = ctx;
  const { requestIbkr } = ctx.http;
  const encodedAccount = encodeURIComponent(accountId);

  async function loadLedgerFx() {
    try {
      fx.ingestLedger(await requestIbkr(`/portfolio/${encodedAccount}/ledger`));
    } catch {
      /* ledger FX lookup is best-effort */
    }
  }

  // The FX book always holds USD (size >= 1), so this guard never lets the ledger load.
  // Kept as-is to preserve fill USD values; see the se-ibkr refactor report.
  async function ensureLedgerFx() {
    if (fx.map.size > 0 || !accountId) return;
    await loadLedgerFx();
  }

  async function getAccountSummary() {
    const cached = readCache.get("summary");
    if (cached) return cached;
    await primer.ensurePortfolioAccountsPrimed(false);
    const summary = await requestIbkr(`/portfolio/${encodedAccount}/summary`);
    return readCache.set("summary", {
      kind: `ibkr-${tradingMode}`,
      accountId,
      liveBroker: tradingMode === "live",
      currency: summary?.totalcashvalue?.currency || "USD",
      cash: Number(summary?.totalcashvalue?.amount ?? 0),
      netLiquidationUsd: Number(summary?.netliquidation?.amount ?? 0),
      buyingPower: Number(summary?.buyingpower?.amount ?? 0),
      rawSummary: summary,
    });
  }

  async function requestOrders() {
    try {
      return await requestIbkr("/iserver/account/orders");
    } catch (error) {
      throw ibkrError(
        `IBKR open orders unreadable: ${error?.message || error}`,
        "IBKR_OPEN_ORDERS_UNREADABLE",
        Number(error?.status) || 503
      );
    }
  }

  /**
   * Right after a session (re)authenticates, the gateway can answer `/iserver/account/orders`
   * with an empty, non-snapshot list while it is still loading the order book. That read
   * once let a second exit go out on a name that already had one working. Ask again once;
   * still empty and not a snapshot is unreadable, not "no orders".
   */
  async function readOrdersSettled() {
    const loading = (d) =>
      d && !Array.isArray(d) && d.snapshot === false && !(d.orders || []).length;
    let data = await requestOrders();
    if (!loading(data)) return data;
    await new Promise((resolve) => setTimeout(resolve, ORDERS_SETTLE_MS));
    data = await requestOrders();
    if (!loading(data)) return data;
    throw ibkrError(
      "IBKR open orders unreadable (order book still loading).",
      "IBKR_OPEN_ORDERS_UNREADABLE",
      503
    );
  }

  /**
   * Working orders. A failed or blocked read throws `IBKR_OPEN_ORDERS_UNREADABLE`:
   * an empty list would read as "no stop, no working buy" and let a sell or a
   * duplicate buy run blind. Callers that only display orders catch it.
   */
  async function listOpenOrders() {
    const cached = readCache.get("openOrders");
    if (cached) return cached;
    const snap = circuit.getSnapshot();
    if (snap.rateLimited || snap.sessionLost || snap.competing) {
      const state = snap.rateLimited
        ? "rate_limited"
        : snap.sessionLost
          ? "session_lost"
          : "competing";
      throw ibkrError(
        `IBKR open orders unreadable (${state}).`,
        "IBKR_OPEN_ORDERS_UNREADABLE",
        503
      );
    }
    const data = await readOrdersSettled();
    const rows = Array.isArray(data) ? data : data?.orders || [];
    const mapCtx = { conidToSymbol, fx, conidToUsdPrice: ctx.conidToUsdPrice };
    const mapped = rows.filter(isWorkingOpenOrder).map((row) => mapIbkrOpenOrderRow(row, mapCtx));
    return readCache.set("openOrders", mapped);
  }

  async function getPositions() {
    const cached = readCache.get("positions");
    if (cached) return cached;
    await primer.ensurePortfolioAccountsPrimed(false);
    const rows = await requestIbkr(`/portfolio/${encodedAccount}/positions/0`);
    if (!Array.isArray(rows)) return [];
    if (!ctx.usingCustomFetch && rows.some((pos) => positionNeedsLedgerFx(pos, fx))) {
      await loadLedgerFx();
    }
    const mapped = rows.map((pos) => mapIbkrPositionRow(pos, { conidToSymbol, fx }));
    return readCache.set("positions", mapped);
  }

  /**
   * Executions of the last week (IBKR's ceiling) as fills the close math reads. A buy older
   * than that is not here; the caller prices such a close from the stored position instead.
   *
   * @param {{ currencyByConid?: Map<number, string> }} [opts] contract currencies from positions
   */
  async function listFills(opts = {}) {
    if (!accountId) return [];
    await primer.ensurePortfolioAccountsPrimed(false);
    const rows = await requestIbkr(
      `/iserver/account/trades?accountId=${encodedAccount}&days=${IBKR_TRADES_MAX_DAYS}`
    );
    if (!Array.isArray(rows)) return [];
    await ensureLedgerFx();
    const fills = [];
    const dropped = new Map();
    for (const row of rows) {
      const fill = mapIbkrTradeToFill(row, {
        conidToSymbol,
        fxToUsdByCurrency: fx.map,
        currencyByConid: opts?.currencyByConid,
      });
      if (!fill) {
        const venue = String(row?.listing_exchange || row?.exchange || "unknown").toUpperCase();
        dropped.set(venue, (dropped.get(venue) || 0) + 1);
        continue;
      }
      if (fill.conid) ctx.rememberConidSymbol(fill.conid, fill.buydySymbol);
      fills.push(fill);
    }
    if (dropped.size) {
      logger.warn("IBKR executions left out of the fills: no symbol, currency or rate for them", {
        action: "ibkrFillsDropped",
        reason: "fill_unmappable",
        droppedByVenue: Object.fromEntries(dropped),
        kept: fills.length,
      });
    }
    return fills;
  }

  return { getAccountSummary, listOpenOrders, getPositions, listFills };
}
