import logger from "@buydy/se-logger";
import { createBybitClient } from "./bybitRequest.js";
import { resolveBybitConfig } from "./config.js";
import { resolveBybitSpotSymbol } from "./symbolMap.js";

function roundQty(qty, lotSizeFilter) {
  const step = Number(lotSizeFilter?.qtyStep || lotSizeFilter?.basePrecision);
  const q = Number(qty);
  if (!Number.isFinite(q) || q <= 0) return "0";
  if (!Number.isFinite(step) || step <= 0) return String(q);
  const decimals = String(step).includes(".") ? String(step).split(".")[1].length : 0;
  const floored = Math.floor(q / step) * step;
  return floored.toFixed(decimals);
}

/**
 * @param {Object} [options]
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {Object} [options.riskLimits]
 * @param {Function} [options.evaluateRisk]
 * @param {string} [options.ownerUserId]
 * @param {"testnet"|"live"|"demo"} [options.tradingMode]
 * @param {typeof fetch} [options.fetchFn]
 */
export function createBybitBrokerAdapter(options = {}) {
  const env = options.env || process.env;
  const config = resolveBybitConfig({
    ...env,
    BYBIT_TRADING_MODE:
      options.tradingMode ||
      (String(env.AGENT_BROKER_MODE || "").includes("live") ? "live" : env.BYBIT_TRADING_MODE),
  });
  const evaluateRisk = options.evaluateRisk || null;
  const riskLimits = options.riskLimits || {};
  const ownerUserId = options.ownerUserId || "local-owner";
  const modeLabel =
    config.tradingMode === "live" || config.tradingMode === "mainnet"
      ? "bybit-live"
      : config.tradingMode === "demo"
        ? "bybit-demo"
        : "bybit-testnet";

  const client = createBybitClient({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey,
    apiSecret: config.apiSecret,
    recvWindow: config.recvWindow,
    fetchFn: options.fetchFn,
  });

  /** @type {Map<string, object>} */
  const instrumentCache = new Map();
  /** @type {Set<string>} */
  const spotSymbols = new Set();

  async function ensureSpotInstruments() {
    if (spotSymbols.size > 0) return;
    const data = await client.request("GET", "/v5/market/instruments-info", {
      query: { category: "spot" },
      auth: false,
    });
    const list = data?.result?.list;
    if (!Array.isArray(list)) return;
    for (const row of list) {
      const symbol = String(row?.symbol || "").toUpperCase();
      if (!symbol) continue;
      spotSymbols.add(symbol);
      instrumentCache.set(symbol, row);
    }
  }

  function assertCredentials() {
    if (!config.hasCredentials) {
      const err = new Error(
        "BYBIT_CREDENTIALS_MISSING: Set BYBIT_API_KEY and BYBIT_API_SECRET (testnet keys from testnet.bybit.com)."
      );
      err.code = "BYBIT_CREDENTIALS_MISSING";
      err.statusCode = 503;
      throw err;
    }
  }

  return {
    kind: modeLabel,
    ownerUserId,
    tradingMode:
      config.tradingMode === "live" || config.tradingMode === "mainnet" ? "live" : "paper",

    async getSessionStatus() {
      try {
        await client.request("GET", "/v5/market/time", { auth: false });
        if (!config.hasCredentials) {
          return { authenticated: false, connected: true, reason: "credentials_missing" };
        }
        const bal = await client.request("GET", "/v5/account/wallet-balance", {
          query: { accountType: config.accountType },
        });
        const ok = bal?.retCode === 0;
        return { authenticated: ok, connected: true, baseUrl: client.baseUrl };
      } catch (error) {
        return {
          authenticated: false,
          connected: false,
          reason: error?.code || error?.message || "session_error",
        };
      }
    },

    async tickleSession() {
      const status = await this.getSessionStatus();
      return {
        sessionLost: !status.authenticated,
        tickleStatus: status.authenticated ? 200 : 401,
        bybit: status,
      };
    },

    async getAccountSummary() {
      assertCredentials();
      const bal = await client.request("GET", "/v5/account/wallet-balance", {
        query: { accountType: config.accountType },
      });
      const coins = bal?.result?.list?.[0]?.coin;
      let cash = 0;
      let equity = 0;
      if (Array.isArray(coins)) {
        for (const row of coins) {
          const coin = String(row?.coin || "").toUpperCase();
          const wallet = Number(row?.walletBalance ?? row?.equity ?? 0);
          const usdVal = Number(row?.usdValue ?? 0);
          equity += Number.isFinite(usdVal) ? usdVal : 0;
          if (coin === config.quoteCoin) cash = wallet;
        }
      }
      if (!equity && cash) equity = cash;
      return {
        kind: modeLabel,
        userId: ownerUserId,
        currency: config.quoteCoin,
        cash,
        netLiquidationUsd: equity,
        buyingPower: cash,
        liveBroker: modeLabel === "bybit-live",
        baseUrl: client.baseUrl,
      };
    },

    async getPositions() {
      assertCredentials();
      await ensureSpotInstruments();
      const bal = await client.request("GET", "/v5/account/wallet-balance", {
        query: { accountType: config.accountType },
      });
      const coins = bal?.result?.list?.[0]?.coin;
      const positions = [];
      if (!Array.isArray(coins)) return positions;
      for (const row of coins) {
        const coin = String(row?.coin || "").toUpperCase();
        const qty = Number(row?.walletBalance ?? 0);
        if (!coin || coin === config.quoteCoin || !(qty > 0)) continue;
        const symbol = `${coin}${config.quoteCoin}`;
        const usdVal = Number(row?.usdValue ?? 0);
        positions.push({
          buydySymbol: `${coin}.BYBIT`,
          symbol,
          quantity: qty,
          avgPrice: qty > 0 && usdVal > 0 ? usdVal / qty : null,
          marketValue: usdVal,
          currency: config.quoteCoin,
        });
      }
      return positions;
    },

    async listOpenOrders() {
      assertCredentials();
      const data = await client.request("GET", "/v5/order/realtime", {
        query: { category: "spot", openOnly: 0, limit: 50 },
      });
      const list = data?.result?.list;
      return Array.isArray(list) ? list : [];
    },

    async resolveInstrumentConid(buydySymbol) {
      await ensureSpotInstruments();
      const bybitSymbol = resolveBybitSpotSymbol(buydySymbol, spotSymbols, config.quoteCoin);
      const known = bybitSymbol && spotSymbols.has(bybitSymbol);
      return {
        buydySymbol: String(buydySymbol || "").toUpperCase(),
        conid: known ? bybitSymbol : null,
        bybitSymbol,
        status: known ? "resolved" : "unresolved",
        quoteCoin: config.quoteCoin,
      };
    },

    /** Lot step and minimum from Bybit's spot instrument info. Null when the pair is unlisted. */
    async getContractLot(buydySymbol) {
      await ensureSpotInstruments();
      const bybitSymbol = resolveBybitSpotSymbol(buydySymbol, spotSymbols, config.quoteCoin);
      const lot = instrumentCache.get(bybitSymbol)?.lotSizeFilter;
      const step = Number(lot?.qtyStep || lot?.basePrecision);
      if (!(step > 0)) return null;
      const min = Number(lot?.minOrderQty);
      return { lotSize: step, minSize: min > 0 ? min : step, source: "bybit_instrument_info" };
    },

    async previewOrder(order = {}) {
      const risk = evaluateRisk ? evaluateRisk(order, riskLimits) : { allowed: true, reasons: [] };
      await ensureSpotInstruments();
      const resolved = await this.resolveInstrumentConid(order.buydySymbol || order.symbol);
      return {
        simulated: true,
        broker: modeLabel,
        risk,
        order,
        bybitSymbol: resolved.bybitSymbol,
        resolved: resolved.status === "resolved",
      };
    },

    async placeOrder(order = {}) {
      assertCredentials();
      const preview = await this.previewOrder(order);
      if (!preview.risk.allowed) {
        const err = new Error(`Bybit order rejected: ${preview.risk.reasons.join(",")}`);
        err.statusCode = 400;
        err.risk = preview.risk;
        throw err;
      }
      const bybitSymbol = preview.bybitSymbol;
      if (!bybitSymbol || !spotSymbols.has(bybitSymbol)) {
        const err = new Error(`Bybit spot symbol not listed: ${bybitSymbol || order.buydySymbol}`);
        err.statusCode = 400;
        err.code = "BYBIT_SYMBOL_UNRESOLVED";
        throw err;
      }
      const instrument = instrumentCache.get(bybitSymbol) || {};
      const lot = instrument?.lotSizeFilter || {};
      const side = String(order.side || "BUY").toUpperCase() === "SELL" ? "Sell" : "Buy";
      const limitPrice = Number(order.limitPrice ?? order.price);
      const qty = roundQty(order.quantity, lot);
      if (Number(qty) <= 0) {
        throw new Error("Bybit order quantity below lot size minimum");
      }

      const body = {
        category: "spot",
        symbol: bybitSymbol,
        side,
        orderType: "Limit",
        qty,
        price: String(limitPrice),
        timeInForce: "GTC",
        orderLinkId: `buydy_${Date.now().toString(36)}`,
      };

      logger.business("[bybit] place-order", {
        symbol: bybitSymbol,
        side,
        qty,
        limitPrice,
      });

      const placed = await client.request("POST", "/v5/order/create", { body });
      return {
        userId: ownerUserId,
        buydySymbol: String(order.buydySymbol || `${bybitSymbol}`).toUpperCase(),
        bybitSymbol,
        side: side.toUpperCase(),
        orderType: "LMT",
        quantity: Number(qty),
        limitPrice,
        status: "submitted",
        broker: modeLabel,
        createdAt: new Date(),
        thesis: order.thesis || null,
        bybitOrderId: placed?.result?.orderId || null,
        raw: placed?.result || placed,
      };
    },
  };
}

export async function probeBybitConnectivity(env = process.env) {
  const config = resolveBybitConfig(env);
  const client = createBybitClient({
    baseUrl: config.baseUrl,
    apiKey: config.apiKey || "probe",
    apiSecret: config.apiSecret || "probe",
    recvWindow: config.recvWindow,
  });
  let time = null;
  try {
    time = await client.request("GET", "/v5/market/time", { auth: false });
  } catch (error) {
    return {
      baseUrl: config.baseUrl,
      tradingMode: config.tradingMode,
      hasCredentials: config.hasCredentials,
      geoBlocked: error?.statusCode === 403,
      error: error?.message || String(error),
    };
  }
  let auth = null;
  if (config.hasCredentials) {
    try {
      auth = await client.request("GET", "/v5/account/wallet-balance", {
        query: { accountType: config.accountType },
      });
    } catch (error) {
      auth = { error: error.message, code: error.code };
    }
  }
  return {
    baseUrl: config.baseUrl,
    tradingMode: config.tradingMode,
    hasCredentials: config.hasCredentials,
    serverTime: time?.result,
    authOk: auth?.retCode === 0,
    auth,
  };
}
