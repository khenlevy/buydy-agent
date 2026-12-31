import { getSystemStockHeatmapViewSlug, isSecondaryListing } from "@buydy/iso-business-types";
import { createTool, requireProviderMethod } from "./createTool.js";
import { filterHeatmapCompaniesForAgent, shapeHeatmapForAgent } from "../shapers/heatmap.js";
import { attachAgentScreenRanks } from "../shapers/agentScreenRank.js";
import { fetchAnnouncedEarningsReportDates } from "../research/filingPriority.js";
import { supplementOpenMarkets } from "../research/openExchangeBatch.js";
import { classifyHeatmapCompanies } from "../decisions/screenTriage.js";
import { filterAvoidedHeatmapCompanies } from "../policy/updateTraderPolicy.js";
import { buildScreenPlan } from "./stockScreen/screenPlan.js";
import { fetchHeatmapPool } from "./stockScreen/fetchHeatmapPool.js";
import {
  isOtcListing,
  orderCompaniesForLiveDisplay,
  rankOrderRows,
} from "./stockScreen/screenOrdering.js";
import { slimTriageRows, symbolsBySector } from "./stockScreen/triageRows.js";
import { SCREEN_STOCKS_HEATMAP_INPUT_SCHEMA } from "./stockScreen/screenInputSchema.js";

/**
 * Avoided symbols, OTC listings and duplicate listings of a multi-listed company (its main
 * listing stays) out, then the view filter. Open-market names the view would
 * hide are added back so a live buy-bar clearer is never lost to a view filter alone.
 */
function screenCompanies(merged, plan, input, context, now) {
  const rank = (rows) => (input.rank === false ? rows : attachAgentScreenRanks(rows, plan.metrics));
  const avoidedPool = filterAvoidedHeatmapCompanies(
    merged,
    context?.traderPolicy?.avoidSymbols || []
  );
  const rankedPool = rank(
    avoidedPool.companies.filter(
      (company) => !isOtcListing(company) && !isSecondaryListing(company)
    )
  );
  const viewRows = filterHeatmapCompaniesForAgent(rankedPool, plan.filterSpec);
  // Country-scoped and broad screens both need ready open-market names.
  // A view filter alone must not hide buy-bar clearers on a live exchange.
  const openExtras = supplementOpenMarkets(rankedPool, viewRows, now);
  const ranked = rank([...viewRows, ...openExtras]);
  const listed = plan.fullPool ? ranked.slice(plan.offset) : ranked;
  return { listed, skippedAvoid: avoidedPool.skippedAvoid };
}

/**
 * @param {object} provider
 * @param {{ maxPages?: number }} [options] page cap per call (default AGENT_SCREEN_MAX_PAGES)
 */
export function createScreenStocksHeatmapTool(provider, options = {}) {
  return createTool({
    name: "screen_stocks_heatmap",
    description:
      "Screen and rank large-cap stocks using Buydy heatmap percentiles. Pass a built-in viewId, or omit viewId and pass filters, priceRangeFilters, includeCountryIsos, groupBy, and groupName to build a one-off view. A built-in view ignores includeCountryIsos and keeps its own price band. Open markets are researched before closed ones. Inside each group the stored rank is kept. Avoided symbols are removed.",
    inputSchema: SCREEN_STOCKS_HEATMAP_INPUT_SCHEMA,
    async execute(input = {}, context) {
      requireProviderMethod(provider, "screenStocksHeatmap");
      const plan = buildScreenPlan(input, context);
      const { merged, heatmap, universeTotal, poolPartial } = await fetchHeatmapPool(
        provider,
        plan,
        {
          maxPages: options.maxPages,
        }
      );
      const now = new Date();
      const { listed, skippedAvoid } = screenCompanies(merged, plan, input, context, now);
      const triage = classifyHeatmapCompanies(listed);
      const displayCompanies =
        input.rank === false ? listed : orderCompaniesForLiveDisplay(listed, now);
      const shaped = shapeHeatmapForAgent(
        {
          ...heatmap,
          viewId: plan.canonicalViewId ? getSystemStockHeatmapViewSlug(plan.canonicalViewId) : null,
          viewName: plan.viewName,
          universeCountBeforeFilter: universeTotal ?? merged.length,
          metrics: plan.visibleMetrics,
          companies: displayCompanies,
          matchedCountAfterFilter: listed.length,
          rankOrder: rankOrderRows(listed),
        },
        plan.limit,
        { visibleMetrics: plan.visibleMetrics }
      );
      const earningsReportDates = await fetchAnnouncedEarningsReportDates();
      return {
        ...shaped,
        ...triage,
        triageRows: slimTriageRows(listed),
        symbolsBySector: symbolsBySector(listed),
        earningsReportDates,
        viewIdPinned: context?.traderPolicy?.pinHeatmapView === true,
        skippedAvoid,
        poolPartial,
      };
    },
  });
}
