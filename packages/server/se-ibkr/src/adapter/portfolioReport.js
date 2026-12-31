import { signedLocalAmountToUsd } from "../currencyUsd.js";
import { sleepMs } from "../shared/sleepMs.js";

/** Last, day P&L, day change %, dividends expected and paid over 12 months (per share). */
const FIELD = Object.freeze({
  dailyPnl: "78",
  dailyPnlRaw: "78_raw",
  changePct: "83",
  dividendsPaid12m: "7672",
});
const FIELD_LIST = "31,78,82,83,7671,7672";
/** The first snapshot call only subscribes; the fields arrive a few seconds later. */
const SNAPSHOT_SETTLE_MS = 3_000;
/** Snapshot rows IBKR answers in one call. */
const SNAPSHOT_MAX_CONIDS = 100;
/** A refused report must not halt trading: see `isReportRead` in gatewayHttp. */
const REPORT_READ = Object.freeze({ isReportRead: true });

/** "+0.42", "-8.40", "1,540.2" and 2.09 are numbers. "5.36K" is rounded, so it is not read. */
function plainNumber(raw) {
  if (raw == null || raw === "") return null;
  const n = Number(String(raw).trim().replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function isoDay(raw) {
  const text = String(raw || "");
  return /^\d{8}$/.test(text)
    ? `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`
    : null;
}

/**
 * IBKR's `/pa/performance` answer as daily points. `returns` are cumulative fractions from the
 * first day, time-weighted, so a deposit or a withdrawal is not a gain or a loss.
 * Null when the answer is not the daily time-weighted series of this account.
 *
 * @param {object|null} body
 * @param {string} accountId
 * @returns {Array<{ date: string, nav: number|null, growth: number }>|null}
 */
export function mapIbkrPerformance(body, accountId) {
  if (body?.pm !== "TWR" || body?.cps?.freq !== "D") return null;
  const mine = (block) => (block?.data || []).find((row) => row?.id === accountId);
  const returns = mine(body.cps)?.returns;
  const dates = body.cps.dates;
  if (!Array.isArray(returns) || !Array.isArray(dates) || returns.length !== dates.length) {
    return null;
  }
  const navs = mine(body.nav)?.navs || [];
  const navOf = new Map(
    (body.nav?.dates || []).map((day, index) => [day, plainNumber(navs[index])])
  );
  const points = [];
  dates.forEach((day, index) => {
    const date = isoDay(day);
    const value = plainNumber(returns[index]);
    if (!date || value == null) return;
    points.push({ date, nav: navOf.get(day) ?? null, growth: 1 + value });
  });
  return points.length ? points : null;
}

/**
 * The account's own totals as IBKR's dashboard shows them, in the base currency:
 * - from `/iserver/account/pnl/partitioned` (the account's `.Core` row): `dailyPnl` (dpl),
 *   `netLiquidationUsd` (nl), `unrealizedPnl` (upl);
 * - from the ledger's BASE entry: `cash`, `realizedPnl`, and value or unrealized where the first
 *   answer lacked them.
 * A figure neither answer sent stays null. Null when neither answer had any.
 *
 * @param {object|null} pnlBody
 * @param {object|null} ledgerBody
 * @param {string} accountId
 */
export function mapAccountTotals(pnlBody, ledgerBody, accountId) {
  const rows = pnlBody?.upnl && typeof pnlBody.upnl === "object" ? pnlBody.upnl : {};
  const core = rows[`${accountId}.Core`] || null;
  const base = ledgerBody?.BASE || null;
  const pick = (...values) => {
    for (const value of values) {
      const n = plainNumber(value);
      if (n != null) return n;
    }
    return null;
  };
  const totals = {
    netLiquidationUsd: pick(core?.nl, base?.netliquidationvalue),
    dailyPnl: pick(core?.dpl),
    unrealizedPnl: pick(core?.upl, base?.unrealizedpnl),
    realizedPnl: pick(base?.realizedpnl),
    cash: pick(base?.cashbalance),
  };
  return Object.values(totals).some((value) => value != null) ? totals : null;
}

/**
 * One holding's day figures in USD. A field IBKR did not send stays null.
 *
 * @param {object} row snapshot row
 * @param {object} position mapped position (`mapIbkrPositionRow`)
 */
export function mapHoldingReading(row, position) {
  const usd = (amount) => signedLocalAmountToUsd(amount, position.currency, position.fxToUsd);
  const changePct = plainNumber(row?.[FIELD.changePct]);
  const paid = plainNumber(row?.[FIELD.dividendsPaid12m]);
  const price = plainNumber(position.nativeMarketPrice);
  return {
    changePct: changePct == null ? null : changePct / 100,
    dailyPnl: usd(plainNumber(row?.[FIELD.dailyPnlRaw]) ?? plainNumber(row?.[FIELD.dailyPnl])),
    dividendYieldPct: paid != null && price > 0 ? paid / price : null,
    dividendAmount: paid == null ? null : usd(paid * position.quantity),
  };
}

/**
 * Read-only figures for the portfolio page. Nothing here is used to decide or size an order.
 *
 * @param {object} ctx adapter context built by `createIbkrBrokerAdapter`
 */
export function createPortfolioReport(ctx) {
  const { accountId, primer, usingCustomFetch } = ctx;
  const { requestIbkr } = ctx.http;

  /**
   * Daily account value and time-weighted return, up to one year. IBKR allows one call per
   * 15 minutes across processes, so the caller must space the calls.
   */
  async function getPerformanceHistory() {
    await primer.ensurePortfolioAccountsPrimed(false);
    const body = await requestIbkr(
      "/pa/performance",
      {
        method: "POST",
        body: JSON.stringify({ acctIds: [accountId], period: "1Y" }),
      },
      REPORT_READ
    );
    return mapIbkrPerformance(body, accountId);
  }

  /**
   * Day change, day P&L and dividends of the held names, keyed by Buydy symbol.
   *
   * @param {object[]} positions mapped positions from `getPositions`
   */
  async function getHoldingReadings(positions) {
    const held = (positions || [])
      .filter((row) => Number(row.conid) > 0 && row.quantity > 0 && row.symbol)
      .slice(0, SNAPSHOT_MAX_CONIDS);
    if (!held.length) return {};
    const conids = held.map((row) => row.conid).join(",");
    const path = `/iserver/marketdata/snapshot?conids=${encodeURIComponent(conids)}&fields=${FIELD_LIST}`;
    await requestIbkr(path, { method: "GET" }, REPORT_READ);
    if (!usingCustomFetch) await sleepMs(SNAPSHOT_SETTLE_MS);
    const rows = await requestIbkr(path, { method: "GET" }, REPORT_READ);
    const byConid = new Map(
      (Array.isArray(rows) ? rows : []).map((row) => [Number(row?.conid), row])
    );
    const out = {};
    for (const position of held) {
      const row = byConid.get(Number(position.conid));
      if (row) out[position.symbol] = mapHoldingReading(row, position);
    }
    return out;
  }

  /** The account's value, day P&L, unrealized and realized P&L, and cash, as IBKR shows them. */
  async function getAccountTotals() {
    await primer.ensurePortfolioAccountsPrimed(false);
    const read = (path) => requestIbkr(path, { method: "GET" }, REPORT_READ).catch(() => null);
    const pnl = await read("/iserver/account/pnl/partitioned");
    const ledger = await read(`/portfolio/${encodeURIComponent(accountId)}/ledger`);
    return mapAccountTotals(pnl, ledger, accountId);
  }

  return { getPerformanceHistory, getHoldingReadings, getAccountTotals };
}
