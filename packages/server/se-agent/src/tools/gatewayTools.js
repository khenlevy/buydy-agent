import { describeMetric, evaluateGoal, listSystemViews } from "@buydy/se-agent-gateway";
import { createTool } from "./createTool.js";
import { getTraderMemory, upsertTraderMemory } from "../journal/agentTraderMemory.js";
import { keepBestOpportunities } from "../journal/opportunitySlate.js";
import { resolveRiskLimitsFromEnv } from "../execution/riskGate.js";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";

export function createDescribeMetricTool() {
  return createTool({
    name: "describe_metric",
    description:
      "Read one catalog metric: definition, unit, whether higher is better, and peer groups. Call this before using a metric id.",
    inputSchema: {
      type: "object",
      properties: { metricId: { type: "string" } },
      required: ["metricId"],
      additionalProperties: false,
    },
    async execute(input = {}) {
      return describeMetric(input.metricId);
    },
  });
}

export function createListViewsTool() {
  return createTool({
    name: "list_views",
    description:
      "List built-in stock, ETF, and index views and the existing POST path used to save a view you will rerun.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    async execute() {
      return { views: listSystemViews() };
    },
  });
}

export function createEvaluateGoalTool() {
  return createTool({
    name: "evaluate_goal",
    description:
      "Rank candidates from readings already stored. Applies portfolio limits. Does not invent missing numbers.",
    inputSchema: {
      type: "object",
      properties: {
        candidates: { type: "array" },
        positions: { type: "array" },
      },
      additionalProperties: false,
    },
    async execute(input = {}) {
      return evaluateGoal({
        candidates: input.candidates,
        positions: input.positions,
        limits: resolveRiskLimitsFromEnv(),
      });
    },
  });
}

export function createSaveResearchTool() {
  return createTool({
    name: "save_research",
    description:
      "Save one evaluated idea onto the two-name slate. The weaker name's notes are dropped. Omit null metrics.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string" },
        type: { type: "string", enum: ["stock", "etf"] },
        oneLiner: { type: "string" },
        dcfQuality: { type: "string" },
        upsidePct: { type: "number" },
        filing: { type: "string" },
        signs: { type: "object", additionalProperties: { type: "number" } },
        status: { type: "string" },
      },
      required: ["symbol", "oneLiner"],
      additionalProperties: false,
    },
    async execute(input = {}, context) {
      const userId = context?.userId || LOCAL_OWNER_USER_ID;
      const memory = await getTraderMemory({ userId });
      const slate = keepBestOpportunities(memory.opportunities || [], [input]);
      const saved = await upsertTraderMemory(
        { opportunities: slate.opportunities, droppedOpportunity: slate.dropped[0] || null },
        { userId }
      );
      return { opportunities: saved.opportunities || [], dropped: slate.dropped };
    },
  });
}

export function createSavedViewTool(provider) {
  return createTool({
    name: "create_view",
    description:
      "Save a stock heatmap, ETF, or index view using the existing web API so you can rerun the same filters. kind is stock, etf, or indexes.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["stock", "etf", "indexes"] },
        name: { type: "string" },
        body: { type: "object" },
      },
      required: ["kind", "name"],
      additionalProperties: false,
    },
    async execute(input = {}) {
      if (!provider || typeof provider.createSavedView !== "function") {
        return {
          error: "create_view_unavailable",
          hint: "POST /api/v1/metrics/heatmap/views, /api/v1/etf/views, or /api/v1/indexes/views with the same body the web UI saves.",
        };
      }
      return provider.createSavedView(input);
    },
  });
}
