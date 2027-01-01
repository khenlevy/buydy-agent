import {
  executeOpenMarketSell,
  listActiveTheses,
  listJournalEntries,
  LOCAL_OWNER_USER_ID,
  nightQuotas,
  resolveCloseGuardMinutes,
  resolvePositionScope,
  resolveRiskLimitsFromEnv,
  reconnectAgentDataPath,
  runAgentLoop,
  upsertTraderThesis,
} from "@buydy/se-agent";
import { readMarketWalk } from "./cycle/marketWalkCache.js";
import { projectSellAudit, projectToolAudit } from "./audit/auditEvent.js";
import { placePreparedOpenMarketBuy, recordOpenMarketBuy } from "./openMarketCycle.js";
import { readOpenMarketBuyDayState, writeOpenMarketBuyDayState } from "./openMarketBuyDayFile.js";
import { readBook, readPicks } from "./picksFile.js";
import { preparedMarkets } from "./prepareUpcomingMarkets.js";
import { syncLiveBook } from "./syncLiveBook.js";
import { isLegacyCodeExit } from "./persist/legacyCodeExit.js";

export { isLegacyCodeExit };
import { recordBrokerTransaction } from "./transactionsFile.js";

/**
 * The thesis behind a held position: the open one, else an exit the code already sent
 * (`invalidated` with `exitOrderAt`, not closed), else a legacy code exit (newest row only).
 * A DAY sell that expired unfilled keeps its stop, entry, and upside this way.
 *
 * @param {string} symbol
 * @param {{ listEntries?: Function }} [options]
 */
export async function loadHoldingThesis(symbol, options = {}) {
  const list = options.listEntries || listJournalEntries;
  const rows = await list({
    userId: LOCAL_OWNER_USER_ID,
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
    (isLegacyCodeExit(rows[0]) ? rows[0] : null)
  );
}

/**
 * Symbols the code may sell: `null` (every position) on a paper ledger or with
 * `AGENT_POSITION_SCOPE=all` on a paper account; otherwise the symbols with an active
 * agent thesis, plus held symbols whose newest thesis is a legacy code exit
 * ({@link isLegacyCodeExit}). A failed read throws, so no position is sold blind.
 *
 * @param {object} deps
 * @param {object} env
 * @param {{ heldSymbols?: string[] }} [scope]
 */
export async function managedSymbols(deps, env, scope = {}) {
  if (resolvePositionScope(env, deps.broker?.kind) === "all") return null;
  const load = deps.listActiveTheses || listActiveTheses;
  const active = await load({ userId: LOCAL_OWNER_USER_ID });
  const managed = new Set(active.keys());
  const loadThesis = deps.loadHoldingThesis || loadHoldingThesis;
  for (const raw of scope.heldSymbols || []) {
    const symbol = String(raw || "").toUpperCase();
    if (!symbol || managed.has(symbol)) continue;
    const thesis = await loadThesis(symbol);
    if (isLegacyCodeExit(thesis)) managed.add(symbol);
  }
  return managed;
}

/**
 * One pass. Prep is the cache already loaded, unless an opening market is missing.
 * A fill syncs the book through the slate. The case outcome names the next symbol.
 *
 * @param {object} deps
 */
export async function runTraderPass(deps) {
  const env = deps.env;
  const closeGuardMinutes = resolveCloseGuardMinutes(env);
  const sync = async () => {
    const synced = await syncLiveBook({ broker: deps.broker, log: deps.log });
    if (!synced.accepted) return synced.positions;
    deps.assignBook(synced);
    return synced.positions;
  };
  return runAgentLoop({
    closeGuardMinutes,
    userMessage: deps.userMessage,
    systemPrompt: deps.systemPrompt,
    traderMachine: deps.traderMachine === true,
    pendingCatalogNeed: deps.pendingCatalogNeed || null,
    problemsDir: deps.problemsDir || null,
    ledgerPath: deps.ledgerPath || null,
    ibkrReady: deps.ibkrReady !== false,
    preparedSymbol: deps.preparedSymbol || null,
    tools: deps.tools,
    env,
    untilStop: true,
    signal: deps.signal,
    llmProvider: deps.llmProvider,
    completeMessages: deps.completeMessages,
    ...nightQuotas(new Date(), {
      maxIterations: Number(env.AGENT_MAX_ITERATIONS) || 20,
      maxToolCallsPerRun: 26,
      maxTokensPerRun: 176_000,
    }),
    allowOrderPlacement: deps.allowOrderPlacement,
    userRiskLimits: {
      ...resolveRiskLimitsFromEnv(env),
      haltActive: deps.haltActive,
    },
    traderPolicy: deps.traderPolicy,
    researchStore: deps.researchStore,
    tablePeers: deps.tablePeers,
    marketOpen: deps.marketOpen,
    alwaysOpenBroker: deps.alwaysOpenBroker,
    resumeFingerprints: deps.resumeFingerprints,
    boardSymbols: deps.boardSymbols,
    heldSymbols: deps.heldSymbols,
    sectorHoldings: deps.sectorHoldings,
    canTradeSymbol: deps.canTradeSymbol,
    equityUsd: deps.equityUsd,
    workingSymbols: deps.workingSymbols,
    readinessSymbol: deps.readinessSymbol,
    readBoard: () => readPicks().opportunities || [],
    buyZone: deps.buyZone,
    exchangeBuyLimits: deps.exchangeBuyLimits,
    readOpenMarketBuyRows: async ({ now } = {}) => {
      const avoid = Array.isArray(deps.traderPolicy?.avoidSymbols)
        ? deps.traderPolicy.avoidSymbols
        : [];
      return readMarketWalk(deps.dataProvider, {
        now: now instanceof Date ? now : new Date(),
        avoidSymbols: avoid,
      });
    },
    prepareOpenMarketShortlist: async ({ now } = {}) => {
      const when = now instanceof Date ? now : new Date();
      const entries = await preparedMarkets({
        now: when,
        entries: deps.prep.entries,
        provider: deps.dataProvider,
        avoidSymbols: deps.traderPolicy?.avoidSymbols,
        log: deps.log,
      });
      deps.prep.entries = entries;
      // Sprint first, so a bench name it seats is no longer offered as a bench name.
      if (typeof deps.onMarketsPrepared === "function") {
        try {
          await deps.onMarketsPrepared(entries);
        } catch (err) {
          deps.log?.business?.("[app-agent-cron] bench-sprint-warn", {
            action: "benchSprint",
            reason: "sprint_failed",
            error: err?.message || String(err),
          });
        }
      }
      let focused = entries;
      if (typeof deps.focusPreopenEntries === "function") {
        try {
          focused = await deps.focusPreopenEntries(entries);
        } catch (err) {
          deps.log?.business?.("[app-agent-cron] preopen-focus-warn", {
            action: "preopenFocus",
            reason: "focus_failed",
            error: err?.message || String(err),
          });
        }
      }
      return focused;
    },
    readPreopenShortlist: () => deps.prep.entries,
    readOpenMarketBuyDayState: () => readOpenMarketBuyDayState(),
    writeOpenMarketBuyDayState: (state) => writeOpenMarketBuyDayState(state),
    readPositions: async () => {
      if ((await deps.resolveLiveCanTrade()) && typeof deps.broker?.getPositions === "function") {
        return deps.broker.getPositions();
      }
      const bookRows = readBook().positions || [];
      return deps.bookPositions().length ? deps.bookPositions() : bookRows;
    },
    readWorkingOrders: async () => {
      if ((await deps.resolveLiveCanTrade()) && typeof deps.broker?.listOpenOrders === "function") {
        const liveOrders = await deps.broker.listOpenOrders();
        const storedOrders = readBook().orders || [];
        if (storedOrders.length !== (Array.isArray(liveOrders) ? liveOrders.length : 0)) {
          await sync();
        }
        return liveOrders;
      }
      return deps.openOrders();
    },
    managedSymbols: (scope) => managedSymbols(deps, env, scope),
    checkOpenMarketHolding: async (position, now) => {
      const liveTradeAllowed = await deps.resolveLiveCanTrade();
      return executeOpenMarketSell({
        position,
        broker: deps.broker,
        provider: deps.dataProvider,
        allowOrderPlacement: liveTradeAllowed,
        riskLimits: resolveRiskLimitsFromEnv(env),
        syncBrokerStop: env.AGENT_SYNC_BROKER_STOP === "true",
        loadThesis: (symbol) => loadHoldingThesis(symbol),
        saveThesis: (thesis) => upsertTraderThesis(thesis, { userId: LOCAL_OWNER_USER_ID }),
        now,
      });
    },
    onOpenMarketSell: async (sellRes) => {
      deps.audit({ kind: "open_market_sell", ...projectSellAudit(sellRes) });
      deps.holdingShadow?.onHoldingChecked(sellRes);
      try {
        recordBrokerTransaction(sellRes);
      } catch {
        /* blotter write is best-effort */
      }
      if (sellRes?.placed === true) await sync();
    },
    placeOpenMarketBuy: (row) =>
      placePreparedOpenMarketBuy(
        {
          resolveLiveCanTrade: deps.resolveLiveCanTrade,
          dataProvider: deps.dataProvider,
          closeGuardMinutes,
          broker: deps.broker,
          env,
          memoryBlocksBuys: deps.memoryBlocksBuys,
        },
        row
      ),
    onOpenMarketBuy: async (buyRes) => {
      await recordOpenMarketBuy(
        {
          orderAttempts: deps.orderAttempts,
          audit: deps.audit,
          syncBookPositions: sync,
        },
        buyRes
      );
      deps.holdingShadow?.onBuyResult(buyRes);
    },
    reconnectDataPath: () => reconnectAgentDataPath(),
    onCaseObserved: (openCase) => deps.onCaseObserved(openCase),
    onCaseClosed: (closed) => deps.onCaseClosed(closed),
    onLlm: (event) => deps.audit({ kind: "llm", ...event }),
    onTool: (trace) => {
      deps.audit({ kind: "tool", ...projectToolAudit(trace) });
      if (trace?.name === "place_limit_order") {
        try {
          recordBrokerTransaction(trace);
        } catch {
          /* blotter write is best-effort */
        }
      }
    },
  });
}
