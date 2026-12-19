import { createTool, requireProviderMethod } from "./createTool.js";
import { etfPercentileStanding } from "../research/researchCase.js";
import { finiteReading } from "../shared/numbers.js";

function etfRows(group) {
  if (Array.isArray(group?.members) && group.members.length > 0) return group.members;
  if (Array.isArray(group?.children)) return group.children;
  return [];
}

function expenseRatio(row) {
  const raw = row?.raw || {};
  return finiteReading(raw.etfExpenseRatio ?? raw.expenseRatio);
}

export function createScreenEtfHeatmapTool(provider) {
  return createTool({
    name: "screen_etf_heatmap",
    description:
      "Screen US-listed ETFs inside a category label. Pass symbol to open one fund: raw expense ratio, dividend yield, 1Y return, top 10 weight, holdings count, AUM, and 1Y low gap, plus each label percentile. A label percentile follows the raw value. Omit nulls. Pass onlyMeta to list label ids.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: {
          type: "string",
          description:
            "Open this one fund. The screen still uses labels. The result is that fund's raw values and label percentiles.",
        },
        onlyMeta: {
          type: "boolean",
          description:
            "When true, returns available ETF heatmap metric definitions and default category label ids.",
        },
        metrics: {
          type: "array",
          items: { type: "string" },
          description: "Optional ETF heatmap UI metric ids.",
        },
        labels: {
          type: "array",
          items: { type: "string" },
          description:
            "ETF category label ids (e.g. ['large-cap', 'dividend']). Unknown ids are ignored.",
        },
        universeLabels: {
          type: "array",
          items: { type: "string" },
          description: "Optional universe label filter.",
        },
        excludeLabels: {
          type: "array",
          items: { type: "string" },
          description: "Optional labels to exclude.",
        },
        onlyComplete: {
          type: "boolean",
          description: "Require complete metrics across selected columns.",
        },
        maxMembersPerGroup: {
          type: "integer",
          minimum: 1,
          maximum: 15,
          description: "Max ETF members to return per category group (default 8).",
        },
      },
      additionalProperties: false,
    },
    async execute(input = {}) {
      requireProviderMethod(provider, "screenEtfHeatmap");
      if (input.onlyMeta === true) {
        const meta = await provider.screenEtfHeatmap({ onlyMeta: true });
        return {
          metrics: meta?.metrics || [],
          metricDefinitions: meta?.metricDefinitions || [],
          defaultLabelIds: meta?.defaultLabelIds || [],
          minSample: meta?.minSample ?? null,
        };
      }

      const maxMembers = Math.min(Math.max(Number(input.maxMembersPerGroup) || 8, 1), 15);
      const requestedLabels = Array.isArray(input.labels)
        ? input.labels.map((item) => String(item || "").trim()).filter(Boolean)
        : [];
      const labels =
        requestedLabels.length > 0
          ? requestedLabels
          : input.symbol
            ? undefined
            : ["buyback", "dividend", "large-cap"];
      const data = await provider.screenEtfHeatmap({
        metrics: input.metrics,
        labels,
        universeLabels: input.universeLabels,
        excludeLabels: input.excludeLabels,
        onlyComplete: input.onlyComplete,
      });

      const rawGroups = Array.isArray(data?.groups) ? data.groups.slice() : [];
      rawGroups.sort((a, b) => {
        const aBuyback = String(a?.labelId || a?.id || "").toLowerCase() === "buyback" ? 0 : 1;
        const bBuyback = String(b?.labelId || b?.id || "").toLowerCase() === "buyback" ? 0 : 1;
        return aBuyback - bBuyback;
      });

      const groups = rawGroups.slice(0, 8).map((g) => {
        const rows = etfRows(g)
          .slice()
          .sort((a, b) => {
            const as = etfPercentileStanding(a);
            const bs = etfPercentileStanding(b);
            if (as != null && bs != null && bs !== as) return bs - as;
            if (as != null && bs == null) return -1;
            if (bs != null && as == null) return 1;
            const ae = expenseRatio(a);
            const be = expenseRatio(b);
            if (ae == null && be == null) return 0;
            if (ae == null) return 1;
            if (be == null) return -1;
            return ae - be;
          });
        return {
          labelId: g.labelId || g.id || null,
          labelName: g.labelName || g.label || g.labelId || g.id || null,
          memberCount: rows.length,
          aggregates: g.aggregates || g.averages || null,
          members: rows.slice(0, maxMembers).map((row) => ({
            symbol: row?.symbol || null,
            name: row?.name || null,
            raw: row?.raw || null,
            percentiles: row?.percentiles || null,
          })),
        };
      });

      return {
        focusedSymbol: input.symbol ? String(input.symbol).trim().toUpperCase() : null,
        asOfDate: data?.asOfDate || null,
        metrics: data?.metrics || [],
        labelIds: data?.labelIds || [],
        onlyComplete: Boolean(data?.onlyComplete),
        meta: data?.meta || null,
        groups,
      };
    },
  });
}
