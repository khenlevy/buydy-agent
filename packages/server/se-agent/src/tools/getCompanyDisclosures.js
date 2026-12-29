import logger from "@buydy/se-logger";
import { createTool, requireProviderMethod } from "./createTool.js";

export function createGetCompanyDisclosuresTool(provider) {
  return createTool({
    name: "get_company_disclosures",
    description:
      "Recent exchange filings for a symbol, companyKey, or region. Each item has access: reachable_metadata (URL stored, body not read) or unreachable with reasonCode (no_attachment_url, attachment_download_failed, parse_failed). Do not invent filing contents when access is unreachable or fundamentals are empty.",
    inputSchema: {
      type: "object",
      properties: {
        symbol: { type: "string" },
        companyKey: { type: "string" },
        region: { type: "string", description: "no | uk | us | …" },
        limit: { type: "integer", minimum: 1, maximum: 25 },
        publishedAfter: {
          type: "string",
          description: "ISO time. Keep filings published after this instant, usually metrics.asOf.",
        },
      },
      additionalProperties: false,
    },
    async execute(input = {}) {
      requireProviderMethod(provider, "getCompanyDisclosures");
      if (!input.symbol && !input.companyKey && !input.region) {
        throw new Error("Provide symbol, companyKey, or region");
      }
      const limit = Math.min(Math.max(Number(input.limit) || 10, 1), 25);
      const result = await provider.getCompanyDisclosures({
        symbol: input.symbol,
        companyKey: input.companyKey,
        region: input.region,
        limit,
        publishedAfter: input.publishedAfter,
      });
      const unreachable = Array.isArray(result?.unreachable) ? result.unreachable : [];
      logger.business("[agent] disclosure-access", {
        symbol: input.symbol || null,
        company: input.companyKey || null,
        region: input.region || null,
        transport: result?.transport || null,
        counts: result?.counts || null,
        unreachable,
        error: result?.error || null,
      });
      // A failed read is a tool failure, never evidence: it must not count as filings reviewed.
      if (result?.error) {
        throw new Error(
          `filings not read: ${result.transportReason || result.error} (${result.statusCode ?? "no status"})`
        );
      }
      return result;
    },
  });
}
