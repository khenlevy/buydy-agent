import {
  getMetricsForAPI,
  getPercentileRuleMetadata,
  getSystemStockHeatmapViewSlug,
  shouldInvertPercentileCategory,
  STOCK_HEATMAP_SYSTEM_VIEWS_RAW,
} from "@buydy/iso-business-types";
import { createTool } from "./createTool.js";

export function createGetMetricAndViewCatalogTool() {
  return createTool({
    name: "get_metric_and_view_catalog",
    description:
      "List canonical Buydy stock metric ids (dbField, category, unit, polarity, outlier rules) and built-in stock heatmap views (slug, columns, filters, priceRangeFilters, geography rules). Call this first when choosing metrics or viewId slugs.",
    inputSchema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          description:
            "Optional metric category filter (dividend, valuation, performance, debt, leverage, profitability, cost, cashflow, earnings)",
        },
        includeViews: {
          type: "boolean",
          description: "Include system heatmap views. Default true.",
        },
      },
      additionalProperties: false,
    },
    async execute(input = {}) {
      const category = typeof input.category === "string" ? input.category.trim() : "";
      const includeViews = input.includeViews !== false;
      const metrics = getMetricsForAPI()
        .filter((metric) => metric.enabled !== false)
        .filter((metric) => !category || metric.category === category)
        .map((metric) => {
          const rules = getPercentileRuleMetadata(metric, metric.id);
          return {
            id: metric.id,
            dbField: metric.dbField,
            category: metric.category,
            label: metric.label,
            unit: metric.unit,
            type: metric.type,
            higherIsBetter: !shouldInvertPercentileCategory(metric.category),
            minSampleSize: rules.minSampleSize,
            outlierPolicy: rules.outlierPolicy || null,
          };
        });

      const views = includeViews
        ? Object.entries(STOCK_HEATMAP_SYSTEM_VIEWS_RAW).map(([id, view]) => ({
            slug: getSystemStockHeatmapViewSlug(id),
            viewId: id,
            name: view.name,
            groupBy: view.groupBy || "sector",
            columns: view.columns || [],
            sectors: view.sectors || null,
            industries: view.industries || null,
            filters: view.filters || [],
            priceRangeFilters: view.priceRangeFilters || {},
            excludeListingExchanges: view.excludeListingExchanges || [],
            includeCountryIsos: view.includeCountryIsos || [],
            includeNameKeywords: view.includeNameKeywords || [],
            dedupeByIsin: Boolean(view.dedupeByIsin),
            rankWithinView: Boolean(view.rankWithinView),
          }))
        : [];

      return { metrics, views };
    },
  });
}
