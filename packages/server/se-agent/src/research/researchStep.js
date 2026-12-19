import { getMetricsForAPI, shouldInvertPercentileCategory } from "@buydy/iso-business-types";
import { discoverCatalog, isKnownMetricTopic } from "@buydy/se-agent-gateway";
import { finiteReading } from "../shared/numbers.js";
import { BRIEFING_IDS, isEtfFindings } from "./researchCase.js";
import { newsShockGateRequired, plungeRegimeFromFindings } from "./plungeRegime.js";
import {
  caseHasStalePriceLinked,
  effectiveCompletedOperations,
  STALE_DIVE_RETRY_MS,
} from "./readingFreshness.js";
import { catalogProblemFromNeed, readAcceptedAutohealTopics } from "./catalogNeed.js";

function directionSentence(metricId) {
  const metric = getMetricsForAPI().find((row) => row.id === metricId);
  if (!metric) return "";
  return shouldInvertPercentileCategory(metric.category) ? "Lower is better." : "Higher is better.";
}

function refreshedStaleDive(caseDoc, now) {
  const ops = caseDoc?.completedOperations;
  if (!Array.isArray(ops) || !ops.includes("deep_dive")) return false;
  let newest = NaN;
  for (const row of Object.values(caseDoc?.findings || {})) {
    if (!row || typeof row !== "object") continue;
    const parsed = Date.parse(row.observedAt);
    if (Number.isFinite(parsed) && !(parsed <= newest)) newest = parsed;
  }
  if (!Number.isFinite(newest)) return false;
  const age = now.getTime() - newest;
  return age >= 0 && age < STALE_DIVE_RETRY_MS;
}

function oneMissingPeer(findings) {
  const sector = findings.profile?.sector;
  const industry = findings.profile?.industry;
  for (const id of BRIEFING_IDS) {
    if (finiteReading(findings[id]?.value) == null) continue;
    if (sector && finiteReading(findings[`sector:${id}`]?.value) == null) {
      return { metric: id, groupBy: "sector", groupName: sector, direction: directionSentence(id) };
    }
    if (industry && finiteReading(findings[`industry:${id}`]?.value) == null) {
      return {
        metric: id,
        groupBy: "industry",
        groupName: industry,
        direction: directionSentence(id),
      };
    }
  }
  return null;
}

/**
 * The one next research step. `step` is the decision; `text` is the prompt sentence.
 *
 * @param {object|null} caseDoc
 * @param {Date} [now]
 * @returns {{ step: ""|"deep_dive"|"filings"|"peer"|"close", text: string }}
 */
export function researchStep(caseDoc, now = new Date(), options = {}) {
  if (!caseDoc?.symbol) return { step: "", text: "", tool: null, input: null };
  if (caseDoc.status && caseDoc.status !== "OPEN")
    return { step: "", text: "", tool: null, input: null };
  const findings = caseDoc.findings || {};
  const symbol = caseDoc.symbol;
  const ops = new Set(effectiveCompletedOperations(caseDoc, now));
  const filingsRead = Boolean(findings.filingNumbers) || ops.has("filing_review");
  const plunge = plungeRegimeFromFindings(findings);
  const asOf = findings.metricsAsOf || findings.postSnapshotDisclosures?.asOf || null;
  if (newsShockGateRequired(findings)) {
    return {
      step: "filings",
      tool: "get_company_disclosures",
      input: { symbol, ...(asOf ? { publishedAfter: asOf } : {}) },
      newsShock: true,
      mandatory: "news_shock",
      postSnapshotRead: false,
      text: `Required next action: get_company_disclosures for ${symbol}${asOf ? ` with publishedAfter ${asOf}` : ""}.`,
    };
  }
  if (isEtfFindings(findings)) {
    if (!filingsRead) {
      return {
        step: "filings",
        tool: "get_company_disclosures",
        input: { symbol },
        mandatory: "unread_filing",
        text: `Required next action: get_company_disclosures for ${symbol}. Then close_research_case.`,
      };
    }
    return {
      step: "close",
      tool: null,
      input: null,
      text: `Required next action: close_research_case for ${symbol}. Reason from the readings on the case. A metric that is not on this fund is not a hole to chase. Say whether it still ranks in its label.`,
    };
  }
  const stalePrice = caseHasStalePriceLinked(caseDoc, now);
  const dove =
    (!stalePrice &&
      (ops.has("deep_dive") ||
        Boolean(findings.dcf) ||
        Object.entries(findings).some(
          ([key, row]) => !key.includes(":") && finiteReading(row?.value) != null
        ))) ||
    (stalePrice && refreshedStaleDive(caseDoc, now));
  if (!dove) {
    return {
      step: "deep_dive",
      tool: "get_company_deep_dive",
      input: { symbols: [symbol] },
      ...(stalePrice ? { mandatory: "stale_price" } : {}),
      text: stalePrice
        ? `Required next action: get_company_deep_dive for ${symbol}. Price-linked readings on the case have a source older than 72h; refresh before closing.`
        : `Required next action: get_company_deep_dive for ${symbol}.`,
    };
  }
  const unreadBaseline =
    findings.filingUnread === true || findings.filingNumbers?.status === "UNREAD";
  const week = finiteReading(findings.PriceChange1W?.value ?? findings.PriceChange1W);
  const disclosureCount = finiteReading(findings.postSnapshotDisclosures?.count);
  const contagionClose =
    findings.indexHydrated === true && week != null && week <= -0.07 && disclosureCount === 0;
  if (
    !filingsRead &&
    !contagionClose &&
    !(plunge?.regime === "UNANNOUNCED_SECTOR_CONTAGION" && !unreadBaseline)
  ) {
    return {
      step: "filings",
      tool: "get_company_disclosures",
      input: { symbol },
      mandatory: "unread_filing",
      text: `Required next action: get_company_disclosures for ${symbol}. A missing filing does not erase the numbers already on the case.`,
    };
  }
  const peer = oneMissingPeer(findings);
  if (peer && !ops.has("peer_comparison")) {
    return {
      step: "peer",
      tool: "get_metric_peer_evidence",
      input: {
        symbol,
        metric: peer.metric,
        groupBy: peer.groupBy,
        groupName: peer.groupName,
      },
      mandatory: "missing_peer",
      text: `Required next action: get_metric_peer_evidence once, metric ${peer.metric}, groupBy ${peer.groupBy}, groupName ${peer.groupName}. ${peer.direction} Then close_research_case.`,
    };
  }
  return applyCatalogNeed(caseDoc, now, options, closeStep(symbol));
}

const CATALOG_TOOL_STEP = Object.freeze({
  get_company_deep_dive: "deep_dive",
  get_company_disclosures: "filings",
  get_metric_peer_evidence: "peer",
});

const CATALOG_TOOL_OP = Object.freeze({
  get_company_deep_dive: "deep_dive",
  get_company_disclosures: "filing_review",
  get_metric_peer_evidence: "peer_comparison",
});

function closeStep(symbol) {
  return {
    step: "close",
    tool: null,
    input: null,
    text: `Required next action: close_research_case for ${symbol}. Reason one metric at a time against the table name. If a round is missing a stored metric, call describe_metric for that id, then one screen_stocks_heatmap for that metric in this company's sector with no viewId. That screen is not a new list. If this symbol is absent, the value is not stored and the round stays missing. create_view only to rerun that same filter. A view does not create a metric. A small gap is an even round. Do not open another name.`,
  };
}

function catalogInput(tool, symbol) {
  if (tool === "get_company_deep_dive") return { symbols: [symbol] };
  return { symbol };
}

function applyCatalogNeed(caseDoc, now, options, closeReturn) {
  const pending = options.pendingCatalogNeed || caseDoc?.pendingCatalogNeed || null;
  const topic = String(pending?.topic || "").trim();
  if (!topic) return closeReturn;
  const accepted = new Set(
    options.acceptedTopics instanceof Set ? options.acceptedTopics : options.acceptedTopics || []
  );
  if (options.ledgerPath) {
    for (const row of readAcceptedAutohealTopics(options.ledgerPath)) accepted.add(row);
  }
  if (accepted.has(topic) || isKnownMetricTopic(topic)) {
    return { ...closeReturn, clearCatalogNeed: true };
  }
  const found = discoverCatalog({ topic, strict: true });
  const tool = found.traderTool;
  const operation = CATALOG_TOOL_OP[tool];
  const spent = new Set(effectiveCompletedOperations(caseDoc, now));
  if (found.resolution === "MAPPED_TOOL" && operation && CATALOG_TOOL_STEP[tool]) {
    if (!spent.has(operation)) {
      return {
        step: CATALOG_TOOL_STEP[tool],
        tool,
        input: catalogInput(tool, caseDoc.symbol),
        clearCatalogNeed: true,
        text: `Required next action: ${tool} for ${caseDoc.symbol}. Catalog need ${topic}.`,
      };
    }
    return { ...closeReturn, clearCatalogNeed: true };
  }
  if (options.problemsDir) {
    catalogProblemFromNeed({
      symbol: caseDoc.symbol,
      topic,
      fact: pending.fact || topic,
      resolution: found.resolution,
      matchedEndpoint: found.matchedEndpoint,
      acceptedTopics: accepted,
      problemsDir: options.problemsDir,
    });
  }
  return { ...closeReturn, clearCatalogNeed: true };
}
