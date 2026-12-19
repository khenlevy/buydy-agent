const MAX_HEADLINES = 3;
const MAX_RISK_FLAGS = 5;
const MAX_SUMMARY = 240;

function clipText(value, max) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  return text.length > max ? text.slice(0, max).trim() : text;
}

function filingItems(result) {
  const items = Array.isArray(result?.items)
    ? result.items
    : Array.isArray(result?.disclosures)
      ? result.disclosures
      : [];
  const unreachable = Array.isArray(result?.unreachable) ? result.unreachable : [];
  return [...items, ...unreachable];
}

function filingPublishedMs(item) {
  const ms = new Date(item?.publishedAt || 0).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/** Push each clipped, distinct value until `max` are kept. Returns false once full. */
function collectDistinct(target, values, clip, max) {
  for (const raw of values) {
    const text = clipText(raw, clip);
    if (!text || target.includes(text)) continue;
    target.push(text);
    if (target.length === max) return false;
  }
  return true;
}

function filingSubstance(result) {
  const newest = filingItems(result).sort((a, b) => filingPublishedMs(b) - filingPublishedMs(a));
  const headlines = [];
  collectDistinct(
    headlines,
    newest.map((item) => item?.title),
    80,
    MAX_HEADLINES
  );
  const flags = [];
  for (const item of newest) {
    if (!collectDistinct(flags, [item?.reasonCode, item?.classification], 40, MAX_RISK_FLAGS)) {
      break;
    }
  }
  const latest = newest.find((item) => filingPublishedMs(item) > 0);
  return {
    headlines,
    latestPublishedAt: latest?.publishedAt ? String(latest.publishedAt) : null,
    riskFlags: flags,
  };
}

function filingSummary(substance, unread) {
  const flags = substance.riskFlags.length ? substance.riskFlags.join(", ") : "";
  const body = [unread, ...substance.headlines, flags].filter(Boolean).join(". ");
  return clipText(body, MAX_SUMMARY) || null;
}

export function evidenceFromFilings(result) {
  const items = result?.items || result?.disclosures || [];
  const unreachable = Array.isArray(result?.unreachable) ? result.unreachable : [];
  const substance = filingSubstance(result);
  const hasNumbers = items.some(
    (item) => item?.fundamentals && Object.keys(item.fundamentals).length > 0
  );
  if (!hasNumbers) {
    return {
      state: "UNREADABLE",
      operation: "filing_review",
      retryAllowed: false,
      reason: unreachable[0]?.reasonCode || "no usable numbers",
      summary: filingSummary(substance, "Filing extraction attempted; no reliable numbers"),
      ...substance,
    };
  }
  return {
    state: "OBSERVED",
    operation: "filing_review",
    summary: filingSummary(substance, ""),
    ...substance,
  };
}
