import {
  getSystemStockHeatmapViewSlug,
  STOCK_HEATMAP_SYSTEM_VIEWS_RAW,
} from "@buydy/iso-business-types";
import {
  discoverCatalog,
  isKnownMetricTopic,
  RESEARCH_COLLECTIONS,
  RESEARCH_ENDPOINTS,
  resolveTraderTool,
  TRADER_ROUTE_TOOL_MAP,
} from "./catalog.js";
import { describeMetric, listMetricSummaries, projectAssetMetric } from "./describeMetric.js";
import {
  BUY_QUALITY_CASH_IDS,
  clearsBuyQualityBar,
  evaluateGoal,
  metricPolarityById,
  MIN_DCF_UPSIDE,
  opportunityConviction,
} from "./evaluateGoal.js";
import { isCashStatementStale, readCashQuality } from "./cashQualityReading.js";
import { buyBarPreGate } from "./buyBarPreGate.js";
import { isIbkrUnlistedLine, isLondonInternationalBoardSymbol } from "./londonIob.js";
import {
  indexDocAdmitted,
  sectorIsCapped,
  stratifiedIndexQueue,
  stratifiedTriage,
} from "./stratifiedTriage.js";
import { formatToolLines } from "./formatToolLines.js";

export function listSystemViews() {
  const stocks = Object.entries(STOCK_HEATMAP_SYSTEM_VIEWS_RAW).map(([id, view]) => ({
    id: getSystemStockHeatmapViewSlug(id) || id,
    name: view.name || id,
    assetTypes: ["stock"],
    origin: "existed",
    createPath: "/api/v1/metrics/heatmap/views",
  }));
  return [
    ...stocks,
    {
      id: "etf_heatmap",
      name: "ETF Heatmap",
      assetTypes: ["etf"],
      origin: "existed",
      createPath: "/api/v1/etf/views",
    },
    {
      id: "etf_screener",
      name: "ETF Screener",
      assetTypes: ["etf"],
      origin: "existed",
      createPath: "/api/v1/etf/views",
    },
    {
      id: "indexes",
      name: "Global markets",
      assetTypes: ["index"],
      origin: "existed",
      createPath: "/api/v1/indexes/views",
    },
  ];
}

export function handleCatalogTool(name, input = {}) {
  if (name === "discover") return discoverCatalog(input);
  if (name === "describe_metric") return describeMetric(input.metricId || input.id);
  if (name === "list_views") return { views: listSystemViews() };
  if (name === "list_metrics") return { metrics: listMetricSummaries(input.category) };
  if (name === "evaluate_goal") return evaluateGoal(input);
  return { error: "unknown_tool", name };
}

export {
  discoverCatalog,
  isKnownMetricTopic,
  RESEARCH_COLLECTIONS,
  RESEARCH_ENDPOINTS,
  resolveTraderTool,
  TRADER_ROUTE_TOOL_MAP,
  describeMetric,
  listMetricSummaries,
  projectAssetMetric,
  evaluateGoal,
  BUY_QUALITY_CASH_IDS,
  MIN_DCF_UPSIDE,
  clearsBuyQualityBar,
  metricPolarityById,
  opportunityConviction,
  buyBarPreGate,
  isCashStatementStale,
  readCashQuality,
  isIbkrUnlistedLine,
  isLondonInternationalBoardSymbol,
  indexDocAdmitted,
  sectorIsCapped,
  stratifiedIndexQueue,
  stratifiedTriage,
  formatToolLines,
};
