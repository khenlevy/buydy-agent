import { createTool, requireProviderMethod } from "./createTool.js";
import { capList } from "../shapers/compactJson.js";

export function createScreenEtfsTool(provider) {
  return createTool({
    name: "screen_etfs",
    description:
      "Screen the US-listed ETF catalog with field ids, labels, JSON filters, and sorts. Returns compact row cells.",
    inputSchema: {
      type: "object",
      properties: {
        fields: {
          type: "array",
          items: { type: "string" },
          description: "ETF field ids from the screener registry",
        },
        labels: { type: "array", items: { type: "string" } },
        excludeLabels: { type: "array", items: { type: "string" } },
        filter: {
          type: "array",
          description: "Screener filter objects `{ field, op, value }`",
        },
        sorts: {
          type: "array",
          description: "Sort specs `{ field, dir }`",
        },
        limit: { type: "integer", minimum: 1, maximum: 25 },
        offset: { type: "integer", minimum: 0 },
      },
      additionalProperties: false,
    },
    async execute(input = {}) {
      requireProviderMethod(provider, "screenEtfs");
      const limit = Math.min(Math.max(Number(input.limit) || 15, 1), 25);
      const result = await provider.screenEtfs({
        fields: Array.isArray(input.fields) ? input.fields.join(",") : undefined,
        labels: Array.isArray(input.labels) ? input.labels.join(",") : undefined,
        excludeLabels: Array.isArray(input.excludeLabels)
          ? input.excludeLabels.join(",")
          : undefined,
        filter: Array.isArray(input.filter) ? JSON.stringify(input.filter) : undefined,
        sorts: Array.isArray(input.sorts) ? JSON.stringify(input.sorts) : undefined,
        limit,
        offset: Math.max(Number(input.offset) || 0, 0),
      });

      const capped = capList(result?.rows || [], limit);
      return {
        universe: result?.universe || null,
        catalogCount: result?.catalogCount ?? null,
        syncedCount: result?.syncedCount ?? null,
        rowCount: result?.rowCount ?? capped.total,
        asOf: result?.asOf || null,
        fields: result?.fields || [],
        labels: result?.labels || [],
        rows: capped.items,
      };
    },
  });
}
