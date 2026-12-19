import { createTool, requireProviderMethod } from "./createTool.js";

export function createGetMetricPeerEvidenceTool(provider) {
  return createTool({
    name: "get_metric_peer_evidence",
    description:
      "Inspect peer-group quality and exact peer distribution behind a stock metric percentile (sector or industry). If `groupName` is provided, returns peer group health (`good`/`weak`/`skipped`), top 5 peers, bottom 5 peers, and the target `symbol`'s exact rank. If `groupName` is omitted, returns peer coverage across all sectors/industries.",
    inputSchema: {
      type: "object",
      properties: {
        metric: {
          type: "string",
          description:
            "Canonical metric id (e.g. 'ValuationDCF_Upside', 'PriceToEarningsCurrent', 'DebtToEbitda', 'DividendYieldCurrent').",
        },
        groupBy: {
          type: "string",
          enum: ["sector", "industry"],
          description: "Peer comparison level ('sector' or 'industry'). Default 'sector'.",
        },
        groupName: {
          type: "string",
          description:
            "Exact sector or industry name (e.g. 'Consumer Defensive', 'Financial Services'). Omit to get coverage summary across all groups.",
        },
        sector: {
          type: "string",
          description: "Optional parent sector filter when groupBy='industry'.",
        },
        symbol: {
          type: "string",
          description:
            "Optional Buydy symbol (e.g. '0OO.F', 'TEL.OL') to spotlight within the peer distribution.",
        },
      },
      required: ["metric"],
      additionalProperties: false,
    },
    async execute(input = {}) {
      requireProviderMethod(provider, "getMetricPeerEvidence");
      const raw = await provider.getMetricPeerEvidence({
        metric: String(input.metric).trim(),
        groupBy: input.groupBy || "sector",
        groupName: input.groupName ? String(input.groupName).trim() : undefined,
        sector: input.sector ? String(input.sector).trim() : undefined,
      });

      if (!Array.isArray(raw?.distribution)) {
        // Coverage mode across groups: cap groups to keep context compact
        const groups = Array.isArray(raw?.groups) ? raw.groups.slice(0, 25) : [];
        return {
          metric: raw?.metric || null,
          groupBy: raw?.groupBy || input.groupBy || "sector",
          totalGroups: Array.isArray(raw?.groups) ? raw.groups.length : 0,
          groups,
        };
      }

      const dist = raw.distribution;
      const rankedRows = dist.filter((r) => r.status === "ranked");
      const targetSymbol = input.symbol ? String(input.symbol).trim().toUpperCase() : null;
      const targetIndex = targetSymbol
        ? dist.findIndex((r) => String(r.symbol).toUpperCase() === targetSymbol)
        : -1;

      return {
        metric: raw.metric,
        group: raw.group,
        rules: raw.rules,
        targetCompany:
          targetIndex >= 0
            ? {
                rankInGroup: targetIndex + 1,
                totalInGroup: dist.length,
                ...dist[targetIndex],
              }
            : null,
        topPeers: rankedRows.slice(0, 5),
        bottomPeers: rankedRows.slice(-5),
      };
    },
  });
}
