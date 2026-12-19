import { createAskBuydyInterfaceTool } from "./askBuydyInterface.js";
import {
  createDescribeMetricTool,
  createEvaluateGoalTool,
  createListViewsTool,
  createSaveResearchTool,
  createSavedViewTool,
} from "./gatewayTools.js";
import { createGetMetricAndViewCatalogTool } from "./getMetricAndViewCatalog.js";
import { createSearchStocksAndUniverseTool } from "./searchStocksAndUniverse.js";
import { createScreenStocksHeatmapTool } from "./screenStocksHeatmap.js";
import { createGetMetricPeerEvidenceTool } from "./getMetricPeerEvidence.js";
import { createGetCompanyDeepDiveTool } from "./getCompanyDeepDive.js";
import { createGetCompanyDisclosuresTool } from "./getCompanyDisclosures.js";
import { createScreenEtfsTool } from "./screenEtfs.js";
import { createScreenEtfHeatmapTool } from "./screenEtfHeatmap.js";
import { createGetMarketIndexesStatusTool } from "./getMarketIndexesStatus.js";
import { createGetExchangeSessionTool } from "./getExchangeSession.js";
import { createGetTraderMemoryTool } from "./getTraderMemory.js";
import { createGetTraderJournalTool } from "./getTraderJournal.js";
import { createUpsertTraderThesisTool } from "./upsertTraderThesis.js";
import { createRecordOrderIntentTool } from "./recordOrderIntent.js";
import { createCloseResearchCaseTool } from "./closeResearchCase.js";
import { createBrokerTools } from "./brokerTools.js";
import { createAssessTradeDecisionTool } from "./assessTradeDecision.js";

/**
 * @param {object} provider BuydyDataProvider
 * @returns {Array<{ name: string, description: string, input_schema: object, execute: Function }>}
 */
export function createReadTools(provider) {
  return [
    createAskBuydyInterfaceTool(),
    createDescribeMetricTool(),
    createListViewsTool(),
    createEvaluateGoalTool(),
    createSaveResearchTool(),
    createSavedViewTool(provider),
    createGetMetricAndViewCatalogTool(),
    createSearchStocksAndUniverseTool(provider),
    createScreenStocksHeatmapTool(provider),
    createGetMetricPeerEvidenceTool(provider),
    createGetCompanyDeepDiveTool(provider),
    createGetCompanyDisclosuresTool(provider),
    createScreenEtfsTool(provider),
    createScreenEtfHeatmapTool(provider),
    createGetMarketIndexesStatusTool(provider),
    createGetExchangeSessionTool(),
    createGetTraderMemoryTool(),
    createGetTraderJournalTool(),
    createUpsertTraderThesisTool(),
    createRecordOrderIntentTool(),
    createCloseResearchCaseTool(),
  ];
}

/**
 * Build full agent toolset combining read-only data tools and optional broker tools.
 *
 * @param {object} provider BuydyDataProvider
 * @param {{ broker?: object, allowOrderPlacement?: boolean }} [options]
 */
export function createAgentTools(provider, options = {}) {
  const readTools = createReadTools(provider);
  if (!options.broker) return readTools;
  return [
    ...readTools,
    createAssessTradeDecisionTool(provider, options.broker),
    ...createBrokerTools(options.broker, {
      allowOrderPlacement: options.allowOrderPlacement === true,
      provider,
    }),
  ];
}

export { computeDeterministicTradeSizing, createBrokerTools } from "./brokerTools.js";

export function toAnthropicToolDefinitions(tools) {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.input_schema,
  }));
}
