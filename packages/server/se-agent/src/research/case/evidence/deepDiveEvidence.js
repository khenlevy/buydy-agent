import { getMetricsForAPI } from "@buydy/iso-business-types";
import { cashQualityFromReadings } from "../../../decisions/cashQualityLabel.js";
import { toIsoTime } from "../../../shared/isoTime.js";
import { finiteReading } from "../../../shared/numbers.js";
import { stampFindingTimes } from "../../readingFreshness.js";
import { BRIEFING_IDS, stockBriefingGaps } from "../briefing.js";
import { formatCaseBuyBarLine } from "../buyBarLines.js";
import { dcfTags, displayReading, fmtDisplayReading } from "../readingFormat.js";

const MISSING_CASH_QUALITY = Object.freeze({
  status: "MISSING",
  cashRoe: null,
  cfoToNetIncome: null,
  fcfConversion: null,
  quality: "N/A",
  reasonCode: "MISSING_DATA",
});

function dcfFinding(model) {
  if (!model) return { status: "NOT_AVAILABLE" };
  const quality = model.quality == null ? null : String(model.quality);
  const reason = model.reasonCode || model.reasonText || null;
  if (quality === "N/A") {
    return {
      status: "NOT_APPLICABLE",
      reason: reason || "quality N/A",
      quality,
    };
  }
  if (model.upsidePct == null && !quality) return { status: "NOT_AVAILABLE" };
  return {
    status: "OBSERVED",
    value: model.upsidePct ?? null,
    quality,
    reason,
    ...(model.sourceAsOf ? { sourceAsOf: model.sourceAsOf } : {}),
  };
}

function cashQualityFinding(stored, observedAt) {
  if (!stored || typeof stored !== "object") {
    return { ...MISSING_CASH_QUALITY, observedAt, sourceAsOf: null };
  }
  return {
    status: "OBSERVED",
    cashRoe: finiteReading(stored.cashRoe),
    cfoToNetIncome: finiteReading(stored.cfoToNetIncome),
    fcfConversion: finiteReading(stored.fcfConversion),
    quality: stored.quality || "N/A",
    reasonCode: stored.reasonCode ?? null,
    observedAt,
    sourceAsOf: toIsoTime(stored.sourceAsOf),
  };
}

function copyReadingGroup(findings, source, prefix, times = {}) {
  if (!source || typeof source !== "object") return 0;
  let count = 0;
  for (const [id, value] of Object.entries(source)) {
    const n = finiteReading(value);
    if (n == null) continue;
    const key = prefix ? `${prefix}:${id}` : id;
    if (findings[key]) continue;
    findings[key] = stampFindingTimes({ status: "OBSERVED", value: n }, times);
    count += 1;
  }
  return count;
}

function metricLabel(id) {
  const metric = getMetricsForAPI().find((row) => row.id === id);
  return metric?.displayName || metric?.label || id;
}

function orderedReadingEntries(source) {
  const first = [...BRIEFING_IDS];
  return Object.entries(source || {})
    .filter(([, value]) => finiteReading(value) != null)
    .sort((a, b) => {
      const ai = first.indexOf(a[0]);
      const bi = first.indexOf(b[0]);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a[0].localeCompare(b[0]);
    });
}

function groupSentence(title, source, maxEntries = 18) {
  const entries = orderedReadingEntries(source);
  const bits = entries
    .slice(0, maxEntries)
    .map(([id, value]) => `${metricLabel(id)} ${displayReading(id, value)}`);
  if (!bits.length) return "";
  const more = entries.length > maxEntries ? ` (+${entries.length - maxEntries} more)` : "";
  return `${title}: ${bits.join("; ")}${more}`;
}

/** Valuation-model findings: DCF, Lynch upside and the 1Y return, stamped with their times. */
function modelFindings(company, observedAt, sourceAsOf) {
  const dcfModel = company?.models?.dcf;
  const dcf = stampFindingTimes(dcfFinding(dcfModel), {
    observedAt,
    sourceAsOf: toIsoTime(dcfModel?.sourceAsOf) || sourceAsOf,
  });
  const findings = { dcf };
  const industry = company?.company?.industry || company?.industry || null;
  const resolvedCash = cashQualityFromReadings(
    {
      industry,
      cashQuality: company?.cashQuality,
      metrics: company?.metrics,
    },
    company?.metrics || {}
  );
  findings.cashQuality = cashQualityFinding(resolvedCash, observedAt);
  const lynch = company?.models?.lynch;
  if (lynch && lynch.upsidePct != null) {
    findings.lynchUpside = stampFindingTimes(
      {
        status: "OBSERVED",
        value: lynch.upsidePct,
        quality: lynch.quality || null,
      },
      { observedAt, sourceAsOf: toIsoTime(lynch.sourceAsOf) || sourceAsOf }
    );
  }
  const year = company?.metrics?.PriceChange1Y;
  if (year != null && year !== "") {
    findings.oneYearReturn = stampFindingTimes(
      { status: "OBSERVED", value: year },
      { observedAt, sourceAsOf }
    );
  }
  return findings;
}

function profileFindings(findings, company, observedAt) {
  const sectorName = company?.company?.sector || company?.sector || null;
  const industryName = company?.company?.industry || company?.industry || null;
  const metricsAsOf =
    company?.percentiles?.asOf ||
    company?.metrics?.percentiles?.asOf ||
    company?.sourceAsOf ||
    null;
  if (metricsAsOf) findings.metricsAsOf = String(metricsAsOf);
  if (sectorName || industryName) {
    findings.profile = {
      status: "OBSERVED",
      sector: sectorName || null,
      industry: industryName || null,
      observedAt,
    };
  }
}

function deepDiveSummary(company, findings) {
  const { dcf } = findings;
  const upside = finiteReading(dcf.value);
  const { quality: qualityTag, upside: shortUpside } = dcfTags(dcf);
  const upsideTag = upside != null ? `${shortUpside} (decimal ${fmtDisplayReading(upside)})` : "";
  const reason = dcf.reason ? `, ${dcf.reason}` : "";
  const barLine = formatCaseBuyBarLine(findings).replace(/^- /, "");
  const groups = [
    groupSentence("Raw", company?.metrics, 16),
    groupSentence("Universe percentile", company?.percentiles?.universe, 12),
    groupSentence("Sector percentile", company?.percentiles?.sector, 12),
    groupSentence("Industry percentile", company?.percentiles?.industry, 12),
  ].filter(Boolean);
  const gaps = stockBriefingGaps(findings);
  const gapLine = gaps.length ? `Gaps: ${gaps.join("; ")}. A gap is not a win and not a loss` : "";
  return [`DCF: ${dcf.status}${qualityTag}${upsideTag}${reason}`, barLine, ...groups, gapLine]
    .filter(Boolean)
    .join(". ");
}

export function evidenceFromDeepDive(result) {
  const company = Array.isArray(result?.companies) ? result.companies[0] : result;
  const observedAt = new Date().toISOString();
  const sourceAsOf =
    toIsoTime(company?.sourceAsOf) ||
    toIsoTime(company?.models?.dcf?.sourceAsOf) ||
    toIsoTime(company?.models?.lynch?.sourceAsOf) ||
    null;
  const times = { observedAt, sourceAsOf };
  const findings = modelFindings(company, observedAt, sourceAsOf);
  const counts = {
    raw: copyReadingGroup(findings, company?.metrics, "", times),
    sector: copyReadingGroup(findings, company?.percentiles?.sector, "sector", {
      observedAt,
    }),
    industry: copyReadingGroup(findings, company?.percentiles?.industry, "industry", {
      observedAt,
    }),
  };
  const universe = copyReadingGroup(findings, company?.percentiles?.universe, "universe", {
    observedAt,
  });
  if (universe) counts.universe = universe;
  const upside = finiteReading(findings.dcf.value);
  if (upside != null && !findings.ValuationDCF_Upside) {
    findings.ValuationDCF_Upside = stampFindingTimes(
      { status: "OBSERVED", value: upside },
      { observedAt, sourceAsOf: findings.dcf.sourceAsOf || sourceAsOf }
    );
  }
  profileFindings(findings, company, observedAt);
  if (company?.liquidityStamped === true) {
    findings.seatLiquidity = {
      stamped: true,
      averageDailyDollarVolume20Usd: finiteReading(company.averageDailyDollarVolume20Usd),
      marketCapUsd: finiteReading(company.marketCapUsd),
      priceUsd: finiteReading(company.priceUsd),
    };
  }
  return {
    state: findings.dcf.status,
    operation: "deep_dive",
    findings,
    summary: deepDiveSummary(company, findings),
    counts,
  };
}
