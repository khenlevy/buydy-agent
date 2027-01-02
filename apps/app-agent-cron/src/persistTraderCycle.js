import {
  attachCloseBenchmarks,
  caseToOpportunity,
  clipCycleSummary,
  DEFAULT_VIEW_ID,
  evaluatePortfolioHalt,
  getTraderMemory,
  insertJournalEntry,
  LOCAL_OWNER_USER_ID,
  mergeTraderMemory,
  resolveRiskLimitsFromEnv,
  resolveAgentLogDir,
  rollupOutcomeScorecard,
  updateTraderPolicy,
  upsertTraderMemory,
} from "@buydy/se-agent";
import { writePicks } from "./picksFile.js";
import { recordCloseBenchmarks } from "./transactionsFile.js";
import { recordDecisionProblems } from "./decisionProblemsFile.js";
import { passDecisionFacts } from "./passDecisionFacts.js";
import {
  equityMarks,
  loadFills,
  loadPersistBook,
  mapOpenOrders,
  positionCurrenciesByConid,
} from "./persist/brokerBook.js";
import {
  closeBaselineVerifiedAfter,
  closeDetectionGate,
  pricedCloses,
  readCloseContext,
} from "./persist/closedOutcomes.js";
import { settleClosedTheses } from "./persist/closeTheses.js";
import { recordBookIntegrity } from "./bookIntegrity.js";
import {
  journalDecisions,
  journalOrders,
  journalOutcomes,
  journalPolicyProposals,
  journalRecommendations,
} from "./persist/journalWrites.js";
import { extractMemoryHints } from "./persist/memoryHints.js";
import { settleCatalogFocus, settleReadinessFocus } from "./persist/passFocus.js";
import { occupiedSymbols, rankSlate, writeBookFile } from "./persist/slateAndBook.js";
import {
  extractActionsFromToolCalls,
  extractDecisionsFromToolCalls,
} from "./persist/toolCallExtract.js";

export { bookSalesFromOutcomes, isUnverifiedBookWipe } from "./persist/closedOutcomes.js";
export { extractActionsFromToolCalls, extractDecisionsFromToolCalls };
export const opportunityFromCase = caseToOpportunity;

const EMPTY_SCORECARD = {
  fills: 0,
  winCount: 0,
  lossCount: 0,
  realizedPnlUsd: 0,
  expectancyUsd: null,
};

function round2(value) {
  return Math.round(value * 100) / 100;
}

function finiteOrNull(value) {
  return Number.isFinite(value) ? value : null;
}

/** Journal the `cycle` row: tools, stop reason, summary, equity, cash, halt. */
function journalCycle({ result, playbookId, durationMs, compactSummary, book, halt }, ctx) {
  return insertJournalEntry(
    {
      kind: "cycle",
      payload: {
        playbookId,
        durationMs,
        toolNames: (result.toolCalls || []).map((c) => c.name).filter(Boolean),
        stopReason: result.stopReason || null,
        compactSummary,
        equity: book.equity,
        cash: book.cash,
        halt,
        usage: result.usage || null,
        allowOrderPlacement: ctx.allowOrderPlacement,
      },
    },
    ctx.journalOpts
  );
}

/** Destructuring defaults apply to `undefined` only; keep that for the merged input. */
function definedOnly(ctx) {
  return Object.fromEntries(Object.entries(ctx).filter(([, value]) => value !== undefined));
}

/** The decision-problems file is best-effort: a failure never blocks the persist. */
function recordPassProblems({ slate, result, orderAttempts, closed, preparedEntries }) {
  try {
    const facts = passDecisionFacts({
      opportunities: slate.opportunities,
      toolCalls: result.toolCalls || [],
      orderAttempts,
      closes: closed,
      preparedEntries,
      barRefusals: result.barRefusals || [],
    });
    recordDecisionProblems(facts.opportunities, {
      toolCalls: facts.toolCalls,
      orderAttempts: facts.orderAttempts,
      closes: facts.closes,
    });
  } catch {
    /* the problem list is best-effort */
  }
}

function scorecardPatch(prev, extracted, scorecardOutcomes) {
  return {
    previews: (Number(prev.scorecard?.previews) || 0) + extracted.recommendations.length,
    places: (Number(prev.scorecard?.places) || 0) + extracted.orders.length,
    fills: scorecardOutcomes.fills,
    winCount: scorecardOutcomes.winCount,
    lossCount: scorecardOutcomes.lossCount,
    realizedPnlUsd: scorecardOutcomes.realizedPnlUsd,
    expectancyUsd: scorecardOutcomes.expectancyUsd,
  };
}

/** The working-memory patch, field order as stored. */
function memoryPatchFields(s) {
  const { prev, book, marks, halt } = s;
  return {
    cycleCount: s.cycleCount,
    playbookId: s.playbookId,
    brokerKind: s.bookKind,
    positionsVerified: !book.skipLiveBrokerSnapshot && !marks.bookChanged,
    closeBaselineVerified: closeBaselineVerifiedAfter({ prev, book, marks }),
    updatedAt: new Date().toISOString(),
    ibkr: {
      accountId: book.account?.accountId || prev.ibkr?.accountId || null,
      cash: finiteOrNull(book.cash),
      equity: finiteOrNull(book.equity),
      buyingPower: finiteOrNull(book.buyingPower),
      deployedPct: round2(book.deployedPct),
      positionCount: book.mappedPositions.length,
    },
    peakEquityUsd: marks.peakEquityUsd || null,
    drawdownPct: halt.drawdownPct != null ? round2(halt.drawdownPct) : null,
    halt: { active: halt.active, reason: halt.reason, until: halt.until },
    openPositions: book.mappedPositions,
    openOrders: s.mappedOrders,
    lastCycleSummary: s.compactSummary,
    lastActions: s.extracted.actions,
    lessons: s.hints.lessons,
    investigating: s.hints.investigating,
    trail: s.hints.trail,
    opportunities: s.slate.opportunities,
    droppedOpportunity: s.slate.dropped[0] || null,
    lastReadiness: s.lastReadiness,
    avoidSymbols: s.policyUpdate.avoidSymbols,
    policy: s.policyUpdate.policy,
    nextFocus: s.hints.nextFocus,
    pendingCatalogNeed: s.hints.pendingCatalogNeed ?? null,
    scorecard: scorecardPatch(prev, s.extracted, s.scorecardOutcomes),
    utcDay: { date: marks.utcDay, startEquityUsd: marks.dayStartEquityUsd },
  };
}

/** Stored memory, the broker book, equity marks, and the portfolio halt. */
async function loadPersistContext(ctx) {
  const { userId, getDb, broker, env, ibkrReady } = ctx;
  const limits = resolveRiskLimitsFromEnv(env);
  const journalOpts = { userId, getDb };
  const prev = await getTraderMemory(journalOpts);
  const book = await loadPersistBook({ broker, ibkrReady, prev, limits });
  const bookKind = broker?.kind || null;
  const marks = equityMarks({ prev, bookKind, equity: book.equity });
  const halt = evaluatePortfolioHalt(
    {
      equityUsd: book.equity,
      peakEquityUsd: marks.peakEquityUsd,
      dayStartEquityUsd: marks.dayStartEquityUsd,
      positionCount: book.mappedPositions.length,
      deployedPct: book.deployedPct,
      ibkrReady,
    },
    limits
  );
  return { journalOpts, prev, book, bookKind, marks, halt };
}

/** Actions, decisions, and memory hints read from this pass's tool calls. */
function extractPass({ prev }, { result, playbookId }) {
  const toolCalls = result.toolCalls || [];
  const hints = extractMemoryHints(toolCalls, prev, result);
  return {
    toolCalls,
    extracted: extractActionsFromToolCalls(toolCalls),
    decisions: extractDecisionsFromToolCalls(toolCalls, {
      playbookId,
      viewId: prev.policy?.nextViewId || DEFAULT_VIEW_ID,
    }),
    hints,
    compactSummary: clipCycleSummary(hints.summary || result.answer || ""),
  };
}

/**
 * Journal the pass in order: cycle, recommendations, orders, decisions, outcomes.
 * Fills are read after the order rows; close context is read before this pass's decisions.
 */
async function journalTrades(s, ctx) {
  const { journalOpts, prev, book, marks, halt, extracted, toolCalls, compactSummary } = s;
  const scorecardOutcomes = await rollupOutcomeScorecard(journalOpts).catch(() => ({
    ...EMPTY_SCORECARD,
  }));
  const cycleDoc = await journalCycle(
    { ...ctx, compactSummary, book, halt },
    { allowOrderPlacement: ctx.allowOrderPlacement, journalOpts }
  );
  await journalRecommendations(extracted.recommendations, journalOpts);
  await journalOrders(extracted.orders, toolCalls, journalOpts);
  const fills = await loadFills(ctx.broker, book.skipLiveBrokerSnapshot, {
    currencyByConid: positionCurrenciesByConid(prev.openPositions, book.mappedPositions),
  });
  // A broker switch (ibkr-paper → paper-local, or back) is not a sale: the first live snapshot
  // after it only replaces the book. An unreadable broker keeps the stored book, so the next
  // readable pass still compares against the last verified list.
  const closed = pricedCloses({
    canDetectCloses: closeDetectionGate({ prev, book, marks }).canDetectCloses,
    prevPositions: prev.openPositions,
    mappedPositions: book.mappedPositions,
    fills,
  });
  // Settle each closed thesis first, so a broker stop-out gets its exit reason and cooldown.
  const settledTheses = await settleClosedTheses(closed, fills, journalOpts).catch(() => []);
  const lastDecisionBySymbol = await readCloseContext(closed, journalOpts);
  if (closed.length && ctx.dataProvider) {
    await attachCloseBenchmarks(closed, ctx.dataProvider);
    recordCloseBenchmarks(closed);
  }
  await journalDecisions(s.decisions, journalOpts);
  const verifiedOutcomes = await journalOutcomes(
    closed,
    lastDecisionBySymbol,
    prev.opportunities,
    journalOpts
  );
  return {
    scorecardOutcomes,
    cycleDoc,
    fills,
    closed,
    verifiedOutcomes,
    settledTheses,
  };
}

/** Run the policy learner on verified closes; a critic cycle journals its proposals. */
async function learnPolicy({ prev, verifiedOutcomes, journalOpts }) {
  const cycleCount = (Number(prev.cycleCount) || 0) + 1;
  const policyUpdate = updateTraderPolicy(prev.policy, verifiedOutcomes, {
    now: new Date(),
    avoidSymbols: prev.avoidSymbols || [],
  });
  await journalPolicyProposals(cycleCount, policyUpdate.policy, journalOpts);
  return { cycleCount, policyUpdate };
}

/** Working orders, the ranked board, decision problems, readiness, and the next focus. */
function settleBoard(s, ctx) {
  const { prev, book, hints, halt, toolCalls, closed } = s;
  const { result } = ctx;
  const mappedOrders = mapOpenOrders(book.openOrders, {
    skipLiveBrokerSnapshot: book.skipLiveBrokerSnapshot,
    prev,
  });
  const closedCase = result.researchClose;
  const occupied = occupiedSymbols(book.mappedPositions, mappedOrders);
  const slate = rankSlate({
    toolCalls,
    closedCase,
    savedPicks: ctx.savedPicks,
    prev,
    occupiedSymbolSet: occupied.occupiedSymbolSet,
    orderAttempts: ctx.orderAttempts,
    buyBook: ctx.buyBook,
  });
  recordPassProblems({ ...ctx, slate, closed });
  const lastReadiness = settleReadinessFocus({
    hints,
    prev,
    result,
    slate,
    closedCase,
    halt,
    screenLeader: ctx.screenLeader,
    heldSymbolSet: occupied.heldSymbolSet,
    workingBuySymbolSet: occupied.workingBuySymbolSet,
  });
  settleCatalogFocus({
    hints,
    prev,
    result,
    closedCase,
    heldSymbolSet: occupied.heldSymbolSet,
  });
  return {
    mappedOrders,
    occupiedSymbolSet: occupied.occupiedSymbolSet,
    slate,
    lastReadiness,
  };
}

/**
 * Trading invariants on the live book (`book-integrity.json`), read by `llm-auto-heal`.
 * Skipped when the broker book was not read this pass, or under `node --test` with no dir.
 */
async function bookIntegrityPass(s, input) {
  if (s.book.skipLiveBrokerSnapshot) return null;
  const dir = resolveAgentLogDir(input.integrityDir);
  if (!dir) return null;
  return recordBookIntegrity({
    broker: input.broker,
    env: input.env,
    equityUsd: s.book.equity,
    settled: s.settledTheses,
    dir,
    userId: input.userId,
    getDb: input.getDb,
  });
}

/**
 * Snapshot IBKR/paper, write cycle + order traces, upsert working memory.
 *
 * @param {Object} ctx
 */
export async function persistTraderCycle(ctx = {}) {
  const input = {
    userId: LOCAL_OWNER_USER_ID,
    result: {},
    env: process.env,
    ibkrReady: true,
    allowOrderPlacement: false,
    savedPicks: [],
    screenLeader: "",
    orderAttempts: [],
    preparedEntries: [],
    ...definedOnly(ctx),
  };
  const s = await loadPersistContext(input);
  Object.assign(s, extractPass(s, input));
  Object.assign(s, await journalTrades(s, input));
  s.bookIntegrity = await bookIntegrityPass(s, input);
  Object.assign(s, await learnPolicy(s));
  Object.assign(s, settleBoard(s, input));

  const memoryPatch = mergeTraderMemory(
    s.prev,
    memoryPatchFields({ ...s, playbookId: input.playbookId }),
    input.userId
  );
  writePicks(s.slate.opportunities, s.slate.dropped[0] || null, {
    allowEmpty: s.occupiedSymbolSet.size > 0,
  });
  const memory = await upsertTraderMemory(memoryPatch, s.journalOpts);
  writeBookFile({ ...s, memory, bookChanged: s.marks.bookChanged });

  return {
    cycleId: s.cycleDoc._id,
    memory,
    halt: s.halt,
    bookIntegrity: s.bookIntegrity?.summary || null,
    settledTheses: s.settledTheses || [],
  };
}
