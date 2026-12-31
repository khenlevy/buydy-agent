import logger from "@buydy/se-logger";
import { assertIbkrGatewayHost } from "./config.js";
import {
  createIbkrOrderSubmissionGuard,
  createIbkrPacer,
  createIbkrSafetyCircuit,
  parseIbkrSnapshotField,
} from "./ibkrSafetyGuard.js";
import { SNAPSHOT_FIELD_LAST } from "./safety/marketSnapshot.js";
import {
  loadIbkrConidSymbols,
  resolveIbkrConidSymbolPath,
  saveIbkrConidSymbol,
} from "./ibkrConidSymbols.js";
import { upperTrim } from "./shared/text.js";
import { createAccountPrimer } from "./adapter/accountPriming.js";
import { resolveIbkrAdapterSettings } from "./adapter/adapterSettings.js";
import { readContractLot } from "./adapter/contractLot.js";
import { createFxRateBook } from "./adapter/fxRateBook.js";
import { createGatewayHttp } from "./adapter/gatewayHttp.js";
import { createInstrumentResolver } from "./instruments/createInstrumentResolver.js";
import { createFigiLookup } from "./instruments/figiLookup.js";
import { createMarketDataReader } from "./adapter/marketData.js";
import { createOrderOps } from "./adapter/orderOps.js";
import { createPortfolioReads } from "./adapter/portfolioReads.js";
import { createPortfolioReport } from "./adapter/portfolioReport.js";
import { createReadCache } from "./adapter/readCache.js";
import { createSessionOps } from "./adapter/sessionOps.js";
import { createUnauthorizedNotifier } from "./adapter/unauthorizedNotifier.js";

export { buildIbkrOrderPayload } from "./adapter/buildIbkrOrderPayload.js";

/**
 * Conid → Buydy symbol pins (persisted beside the agent logs unless a custom fetch is used).
 * A new pin invalidates the positions cache so `mappedBy` picks it up.
 */
function createConidSymbolBook(fileOption, readCache) {
  const filePath = resolveIbkrConidSymbolPath(fileOption);
  /** @type {Map<number, string>} */
  const conidToSymbol = loadIbkrConidSymbols(filePath);
  function remember(conid, symbol) {
    const id = Number(conid);
    const sym = upperTrim(symbol);
    if (!Number.isFinite(id) || id <= 0 || !sym) return;
    conidToSymbol.set(id, sym);
    readCache.invalidate("positions");
    saveIbkrConidSymbol(filePath, id, sym);
  }
  return { conidToSymbol, remember };
}

/**
 * Builds the shared collaborators every adapter method uses.
 *
 * @param {object} options createIbkrBrokerAdapter options
 */
function createAdapterContext(options) {
  const settings = resolveIbkrAdapterSettings(options);
  const { baseConfig, gatewayUrl, accountId, usingCustomFetch, nowMs } = settings;

  assertIbkrGatewayHost(gatewayUrl, {
    allowRemoteHost: baseConfig.allowRemoteHost,
    allowedHosts: baseConfig.allowedHosts,
  });

  const circuit = createIbkrSafetyCircuit({
    ...settings.circuitOptions,
    logger,
  });
  const pacer = createIbkrPacer(settings.pacerOptions);
  const orderGuard = createIbkrOrderSubmissionGuard(settings.orderGuardOptions);
  const readCache = createReadCache(nowMs);
  const conidSymbols = createConidSymbolBook(settings.conidSymbolFileOption, readCache);

  // The primer is created after http, but http resets it on 401/403.
  let primer = null;
  const http = createGatewayHttp({
    gatewayUrl,
    fetchFn: settings.fetchFn,
    timeoutMs: baseConfig.timeoutMs,
    circuit,
    pacer,
    onAuthRejected: () => primer.reset(),
    unauthorizedNotifier: createUnauthorizedNotifier(settings.onUnauthorized, logger),
  });
  primer = createAccountPrimer({ accountId, circuit, http, usingCustomFetch });

  return {
    ...settings,
    circuit,
    pacer,
    orderGuard,
    readCache,
    http,
    primer,
    conidToSymbol: conidSymbols.conidToSymbol,
    rememberConidSymbol: conidSymbols.remember,
    /** @type {Map<number, number>} */
    conidToUsdPrice: new Map(),
    fx: createFxRateBook(),
    marketData: createMarketDataReader({
      requestIbkr: http.requestIbkr,
      usingCustomFetch,
      nowMs,
    }),
    logger,
  };
}

/**
 * Interactive Brokers Client Portal Web API implementation of `@buydy/se-agent` BrokerAdapter.
 *
 * Zero-Harm / Zero-Force-Retry Architecture:
 * - Never submits credentials or retries failed HTTP/auth/order requests.
 * - Serializes all gateway calls via a FIFO mutex so `/orders` + `/iserver/reply/{id}` never interleave with `/tickle`.
 * - Enforces IBKR global (<=5 req/s) and endpoint-specific (e.g. 1 req / 5.5s on `/iserver/account/orders`) pacing.
 * - Trips a durable 15-minute cooldown circuit breaker on any HTTP 429 to prevent IP penalty-box escalation.
 * - Preflights `/portfolio/accounts` + `/iserver/accounts` and blocks restricted, closed, or Lite accounts.
 * - Classifies precautionary `/iserver/reply/{id}` prompts and refuses dangerous margin/market-data/limit warnings.
 * - Protects Order Efficiency Ratio (OER) with whole-share enforcement, per-symbol cooldown, and hourly order caps.
 */
export function createIbkrBrokerAdapter(options = {}) {
  const ctx = createAdapterContext(options);
  const { accountId, tradingMode, circuit } = ctx;
  const sessionOps = createSessionOps({
    circuit,
    requestIbkr: ctx.http.requestIbkr,
    ssodhPostInitPauseMs: ctx.ssodhPostInitPauseMs,
    logger,
  });
  const portfolioReads = createPortfolioReads(ctx);
  const portfolioReport = createPortfolioReport(ctx);
  const orderOps = createOrderOps(ctx);

  return {
    kind: `ibkr-${tradingMode}`,
    ownerUserId: ctx.ownerUserId,
    accountId,
    tradingMode,

    getSafetyStatus() {
      return circuit.getSnapshot();
    },

    getSessionStatus: sessionOps.getSessionStatus,
    ensureBrokerageSession: sessionOps.ensureBrokerageSession,
    tickleSession: sessionOps.tickleSession,

    getAccountSummary: portfolioReads.getAccountSummary,
    listOpenOrders: portfolioReads.listOpenOrders,
    getPositions: portfolioReads.getPositions,
    listFills: portfolioReads.listFills,
    getPerformanceHistory: portfolioReport.getPerformanceHistory,
    getHoldingReadings: portfolioReport.getHoldingReadings,
    getAccountTotals: portfolioReport.getAccountTotals,

    rememberInstrument(conid, symbol) {
      ctx.rememberConidSymbol(conid, symbol);
    },

    /**
     * Last trade from snapshot field 31. Null when the gateway is down, the
     * contract is halted, or the field is empty. Does not place or preview an order.
     *
     * @param {number|string} conid
     * @returns {Promise<number|null>}
     */
    async readLastPrice(conid) {
      try {
        const row = await ctx.marketData.warmMarketSnapshot(conid, {
          isOrderAction: false,
        });
        if (!row) return null;
        const last = parseIbkrSnapshotField(row[SNAPSHOT_FIELD_LAST]);
        if (last.halted || last.price == null || last.price <= 0) return null;
        return last.price;
      } catch {
        // A price read never fails the caller; null means "no usable last trade".
        return null;
      }
    },

    resolveInstrumentConid: createInstrumentResolver({
      requestIbkr: ctx.http.requestIbkr,
      rememberConidSymbol: ctx.rememberConidSymbol,
      conidToSymbol: ctx.conidToSymbol,
      lookupFigi: createFigiLookup(),
    }),

    /**
     * The board lot for a symbol from IBKR's contract rules (`info-and-rules`, cached per
     * conid). Returns a refusal reason when the contract or its rules are unreadable.
     *
     * @param {string} buydySymbol
     * @param {{ isin?: string, currency?: string }} [extras]
     */
    async getContractLot(buydySymbol, extras = {}) {
      return readContractLot(
        () => this.resolveInstrumentConid(buydySymbol, extras),
        ctx.marketData.fetchContractInfo
      );
    },

    // `this` is the adapter, so an overridden `resolveInstrumentConid` is honoured.
    async previewOrder(order = {}) {
      return orderOps.previewOrder(this, order);
    },

    async placeOrder(order = {}) {
      return orderOps.placeOrder(this, order);
    },

    /** Cancel one working order by IBKR order id (used to clear a bracket before a thesis exit). */
    async cancelOrder(orderId, meta = {}) {
      return orderOps.cancelOrder(orderId, meta);
    },

    /** Raise a working SELL STP (stop ratchet). Off unless the trader sets `AGENT_SYNC_BROKER_STOP=true`. */
    async modifyStopOrder(input = {}) {
      return orderOps.modifyStopOrder(input);
    },
  };
}
