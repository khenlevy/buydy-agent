// Clips a recent tool result: key-line projection, else as-is when short, else slim companies JSON or a cut.
import { digestToolResult } from "./digestToolResult.js";
import { parseJsonObject } from "./toolBlocks.js";

const RECENT_RESULT_CHARS = 6_000;
const MAX_LINES = 8;
const LINE_VALUE_CHARS = 180;
const SLIM_COMPANIES = 6;

/** Up to eight `key: value` lines from the fields the model reads first; null when none is set. */
function projectToolLines(content) {
  const parsed = parseJsonObject(content);
  if (!parsed) return null;
  const lines = [];
  const push = (key, value) => {
    if (lines.length >= MAX_LINES || value == null || value === "") return;
    lines.push(`${key}: ${String(value).slice(0, LINE_VALUE_CHARS)}`);
  };
  push("symbol", parsed.symbol);
  push("state", parsed.state);
  push("operation", parsed.operation);
  push("summary", parsed.summary);
  push("viewId", parsed.viewId);
  push("matched", parsed.matchedCountAfterFilter);
  push("error", parsed.error);
  if (Array.isArray(parsed.symbols) && parsed.symbols.length) {
    push("symbols", parsed.symbols.slice(0, 6).join(", "));
  }
  const company = Array.isArray(parsed.companies) ? parsed.companies[0] : null;
  const dcf = company?.models?.dcf || parsed.models?.dcf || null;
  if (dcf) {
    push("dcf_quality", dcf.quality);
    push("dcf_upside", dcf.upsidePct);
    push("dcf_reason", dcf.reasonCode);
  }
  return lines.length ? lines.join("\n") : null;
}

function slimCompany(row) {
  return {
    symbol: row?.symbol || null,
    name: row?.name || null,
    sector: row?.sector || null,
    industry: row?.industry || null,
    countryISO: row?.countryISO || null,
    opportunityScore: row?.opportunityScore ?? null,
    raw: row?.raw || null,
    percentiles: row?.percentiles || null,
  };
}

/** @param {string} content */
export function clipRecentResult(content) {
  const projected = projectToolLines(content);
  if (projected) return projected;
  if (content.length <= RECENT_RESULT_CHARS) return content;
  const parsed = parseJsonObject(content);
  if (!parsed || !Array.isArray(parsed.companies)) {
    return `${content.slice(0, RECENT_RESULT_CHARS)}…`;
  }
  const slim = {
    ...parsed,
    clipped: true,
    companies: parsed.companies.slice(0, SLIM_COMPANIES).map(slimCompany),
  };
  const json = JSON.stringify(slim);
  if (json.length <= RECENT_RESULT_CHARS) return json;
  return digestToolResult(content);
}
