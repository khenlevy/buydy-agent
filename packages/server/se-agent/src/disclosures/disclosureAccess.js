import logger from "@buydy/se-logger";

export const DISCLOSURE_API_UNREACHABLE = "disclosure_api_unreachable";

/**
 * Stable filing payload when the stocks API route is absent or errors.
 * Lists are empty arrays. Callers that read `items`, `unreachable`, `fundamentals`,
 * or `counts` do not see undefined.
 *
 * @param {{ symbol?: string, companyKey?: string, region?: string }} [filter]
 * @param {{ message?: string, statusCode?: number|null, transportReason?: string, transport?: string }} [extra]
 */
export function unreachableDisclosureRead(filter = {}, extra = {}) {
  return {
    error: DISCLOSURE_API_UNREACHABLE,
    reason: DISCLOSURE_API_UNREACHABLE,
    message: extra.message || "disclosure route unavailable",
    transport: extra.transport || "stocks-api",
    statusCode: extra.statusCode ?? null,
    transportReason: extra.transportReason || "api_unavailable",
    collection: null,
    query: {
      symbol: filter.symbol || null,
      companyKey: filter.companyKey || null,
      region: filter.region || null,
    },
    counts: { items: 0, reachable: 0, unreachable: 0 },
    publishedAfterCount: null,
    unreachable: [],
    items: [],
    fundamentals: [],
  };
}

/**
 * Count filings published after the case's metric snapshot, read from the Buydy API, and store it
 * on the case: a new filing must be read before the name can qualify. A failed read or a missing
 * snapshot leaves the case unchanged; a count is never invented.
 *
 * @param {{ getCompanyDisclosures?: Function }|null|undefined} market the API data provider
 * @param {object|null} caseDoc
 */
export async function attachPostSnapshotDisclosures(market, caseDoc) {
  const asOf = caseDoc?.findings?.metricsAsOf;
  if (!caseDoc?.symbol || !asOf || typeof market?.getCompanyDisclosures !== "function") {
    return caseDoc;
  }
  const read = await market.getCompanyDisclosures({
    symbol: caseDoc.symbol,
    publishedAfter: asOf,
    limit: 1,
  });
  const count = read?.error ? null : read?.publishedAfterCount;
  if (!Number.isInteger(count)) {
    logger.warn("[agent] filings after the metric snapshot not counted", {
      action: "postSnapshotFilingsUnread",
      reason: read?.reason || "count_missing",
      symbol: caseDoc.symbol,
      transportReason: read?.transportReason || null,
    });
    return caseDoc;
  }
  return {
    ...caseDoc,
    findings: {
      ...caseDoc.findings,
      postSnapshotDisclosures: { count, asOf: String(asOf) },
    },
  };
}
