// One-line digest of an older tool result: case state, a screen summary, or squashed plain text.
import { parseJsonObject } from "./toolBlocks.js";

const PLAIN_DIGEST_CHARS = 240;

function caseDigest(parsed) {
  return JSON.stringify({
    state: parsed.state || parsed.outcome || null,
    summary: parsed.summary || parsed.nextAction || null,
    findings: parsed.findings || null,
    reason: parsed.reason || null,
    operation: parsed.operation || null,
    ...(Array.isArray(parsed.symbols) && parsed.symbols.length
      ? { symbols: parsed.symbols.slice(0, 8) }
      : {}),
    ...(parsed.nextSymbol ? { nextSymbol: parsed.nextSymbol } : {}),
    cached: parsed.cached === true,
  });
}

function screenDigest(parsed) {
  const companies = Array.isArray(parsed.companies) ? parsed.companies : [];
  const symbols = companies
    .map((row) => row?.symbol)
    .filter(Boolean)
    .slice(0, 6);
  return JSON.stringify({
    digest: true,
    viewId: parsed.viewId || null,
    matched: parsed.matchedCountAfterFilter ?? null,
    symbols,
    symbol: parsed.symbol || symbols[0] || null,
    error: parsed.error || null,
    alreadyRan: parsed.alreadyRan === true ? true : undefined,
  });
}

/** @param {string} content */
export function digestToolResult(content) {
  const parsed = parseJsonObject(content);
  if (!parsed) return String(content).replace(/\s+/g, " ").trim().slice(0, PLAIN_DIGEST_CHARS);
  if (parsed.state || parsed.findings || parsed.summary || parsed.closed) return caseDigest(parsed);
  return screenDigest(parsed);
}
