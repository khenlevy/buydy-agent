/**
 * Public entry for one research case: tool classification, evidence, walk order,
 * case lifecycle and the receipt the model reads. Each concern lives under ./case/.
 */
export {
  PRICE_LINKED_FRESHNESS_MS,
  PRICE_LINKED_READING_IDS,
  caseHasStalePriceLinked,
  effectiveCompletedOperations,
  isWithheldStaleReading,
  readingAgeLabel,
} from "./readingFreshness.js";

export { RESEARCH_OUTCOMES, EVIDENCE_STATES, RESEARCH_BUDGET } from "./case/researchConstants.js";

export {
  BRIEFING_IDS,
  ETF_BRIEFING,
  briefingGapPhrases,
  caseGapPhrases,
  dcfIsNotApplicable,
  etfBriefingGapPhrases,
  etfMetricMeta,
  isBriefingSignKey,
  isEtfFindings,
} from "./case/briefing.js";

export {
  fingerprint,
  isComparisonScreen,
  isGuardedResearchTool,
  isScreenTool,
  isTickerResearchTool,
  symbolFromInput,
} from "./case/toolKinds.js";

export { evidenceFromToolResult } from "./case/evidence/toolEvidence.js";

export { compareScreenRanks, etfPercentileStanding, screenRanks } from "./case/screenRanks.js";

export {
  WEEKEND_READY_PER_MARKET,
  closedCaseBlocksLiveMarket,
  firstTradableSymbol,
  hasOpenStockExchange,
  openMarketSweep,
  openMarketTriageCounts,
  orderSymbolsForTrade,
  orderedScreenSymbols,
  triageCursorSymbols,
  weekendReadyQueue,
} from "./case/walk/sessionOrder.js";

export { STAGING_LEAD_MINUTES, stagedClosedIndexSymbols } from "./case/walk/stagedIndex.js";

export {
  buyDiscoveryClosed,
  screenWalkSymbols,
  selectNextSymbol,
  stratifiedWalkSymbols,
} from "./case/walk/screenWalk.js";

export { refreshScreenSummary, screenSessionLine } from "./case/walk/screenSession.js";

export {
  budgetStatus,
  caseWasResearched,
  closeCase,
  decisionFromCase,
  deferCase,
  emptyOpenCase,
  isBlockingClose,
  isCloseStepAction,
  mergeFindings,
  nextResearchAction,
  priorDeferredContext,
  screenIsFresh,
  shouldReuseEvidence,
} from "./case/caseLifecycle.js";

export { formatCaseReceipt, formatCloseLine } from "./case/caseReceipt.js";

export { receiptBody } from "./case/receiptBody.js";
