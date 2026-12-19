export const DISCLOSURE_API_UNREACHABLE = "disclosure_api_unreachable";

const DOWNLOAD_FAILURES = new Set([
  "attachment_download_failed",
  "attachment_decode_failed",
  "attachment_too_large",
]);

function compactAttachment(attachment) {
  if (!attachment || typeof attachment !== "object" || !attachment.url) return null;
  return {
    url: String(attachment.url),
    fileType: attachment.fileType || attachment.type || null,
    isPrimary: attachment.isPrimary === true,
  };
}

/**
 * Classify one stored filing for the agent. `reachable_metadata` means a document
 * URL is stored. It does not mean the PDF text was read.
 *
 * @param {Record<string, unknown>} doc
 * @param {{ reasonCodeIfEmpty?: string|null, succeeded?: boolean, pathTaken?: string|null }|null} [trace]
 */
export function assessDisclosureItem(doc = {}, trace = null) {
  const attachments = (Array.isArray(doc.attachments) ? doc.attachments : [])
    .map(compactAttachment)
    .filter(Boolean);
  const traceReason = trace?.reasonCodeIfEmpty || null;
  const storedReason =
    (typeof doc.reasonCodeIfEmpty === "string" && doc.reasonCodeIfEmpty) || traceReason || null;

  let access = "reachable_metadata";
  let reasonCode = storedReason;

  if (doc.parseStatus === "failed") {
    access = "unreachable";
    reasonCode = storedReason || "parse_failed";
  } else if (storedReason && DOWNLOAD_FAILURES.has(storedReason)) {
    access = "unreachable";
    reasonCode = storedReason;
  } else if (attachments.length === 0) {
    access = "unreachable";
    reasonCode = storedReason || "no_attachment_url";
  }

  return {
    id: doc._id || doc.id || null,
    title: doc.title || null,
    publishedAt: doc.publishedAt || null,
    region: doc.region || null,
    sourceName: doc.sourceName || doc.source || null,
    ticker: doc.ticker || null,
    companyKey: doc.companyKey || null,
    companyName: doc.companyName || null,
    classification: doc.classification || null,
    externalUrl: doc.externalUrl || null,
    isin: doc.isin || null,
    parseStatus: doc.parseStatus || null,
    attachmentCount: attachments.length,
    primaryUrl: attachments.find((item) => item.isPrimary)?.url || attachments[0]?.url || null,
    access,
    reasonCode,
    extractionSucceeded: trace ? trace.succeeded === true : null,
  };
}

/**
 * @param {Array<ReturnType<typeof assessDisclosureItem>>} items
 */
export function summarizeDisclosureAccess(items = []) {
  const unreachable = items.filter((item) => item.access === "unreachable");
  return {
    counts: {
      items: items.length,
      reachable: items.length - unreachable.length,
      unreachable: unreachable.length,
    },
    unreachable: unreachable.slice(0, 8).map((item) => ({
      id: item.id,
      title: item.title,
      publishedAt: item.publishedAt,
      sourceName: item.sourceName,
      reasonCode: item.reasonCode,
      externalUrl: item.externalUrl,
    })),
  };
}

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
    unreachable: [],
    items: [],
    fundamentals: [],
  };
}

/**
 * Product Mongo is not opened. The HTTP provider is the only filing read.
 * @param {unknown} _db
 * @param {{ symbol?: string, companyKey?: string, region?: string }} [filter]
 */
export async function loadDisclosureRead(_db, filter = {}) {
  return unreachableDisclosureRead(filter);
}

/**
 * A filing count is not invented when the route is absent. The case is returned unchanged.
 * @param {unknown} _db
 * @param {object|null} caseDoc
 */
export async function attachPostSnapshotDisclosures(_db, caseDoc) {
  return caseDoc;
}
