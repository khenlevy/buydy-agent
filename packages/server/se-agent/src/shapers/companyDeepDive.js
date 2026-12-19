import { toIsoTime } from "../shared/isoTime.js";
import { getMetricsForAPI } from "@buydy/iso-business-types";
import { extractStoredCompanyPrice } from "../decisions/portfolio/storedCompanyPrice.js";
import { finiteReading } from "../shared/numbers.js";

function pickValuationModel(metrics) {
  if (!metrics || typeof metrics !== "object") return null;
  const dcf = metrics.valuationDCF || null;
  const lynch = metrics.valuationLynch || null;
  return {
    dcf: dcf
      ? {
          upsidePct: dcf.upsidePct ?? null,
          fairValue: dcf.fairValue ?? null,
          currentPrice: dcf.currentPrice ?? dcf.inputs?.currentPrice ?? null,
          quality: dcf.quality ?? null,
          reasonCode: dcf.metadata?.reasonCode ?? null,
          reasonText: dcf.metadata?.reasonText ?? null,
          sourceAsOf:
            toIsoTime(dcf.metadata?.timestamp) || toIsoTime(dcf.metadata?.fxTimestamp) || null,
        }
      : null,
    lynch: lynch
      ? {
          upsidePct: lynch.upsidePct ?? null,
          fairValue: lynch.fairValue ?? null,
          quality: lynch.quality ?? null,
          sourceAsOf: toIsoTime(lynch.metadata?.timestamp) || null,
        }
      : null,
  };
}

function readPath(root, field) {
  if (!root || !field) return null;
  if (!String(field).includes(".")) return finiteReading(root[field]);
  const value = String(field)
    .split(".")
    .reduce((obj, key) => (obj && typeof obj === "object" ? obj[key] : undefined), root);
  return finiteReading(value);
}

function catalogMetrics() {
  return getMetricsForAPI().filter((metric) => metric?.id && metric.enabled !== false);
}

/**
 * Finite catalog readings only. Nulls are omitted.
 * Percentiles stay split into sector and industry so they are not mixed with the raw value.
 *
 * @param {object} metrics
 */
export function catalogReadingsFromMetrics(metrics) {
  const raw = {};
  const sector = {};
  const industry = {};
  if (!metrics || typeof metrics !== "object") return { raw, sector, industry };
  for (const metric of catalogMetrics()) {
    const value = readPath(metrics, metric.dbField) ?? readPath(metrics, metric.id);
    if (value != null) raw[metric.id] = value;
    const sectorValue =
      readPath(metrics.percentiles?.sector, metric.dbField) ??
      readPath(metrics.percentiles?.sector, metric.id);
    if (sectorValue != null) sector[metric.id] = sectorValue;
    const industryValue =
      readPath(metrics.percentiles?.industry, metric.dbField) ??
      readPath(metrics.percentiles?.industry, metric.id);
    if (industryValue != null) industry[metric.id] = industryValue;
  }
  return { raw, sector, industry };
}

function compactCompanyProfile(company) {
  if (!company || typeof company !== "object") return null;
  const { description, logoUrl, webUrl, ...rest } = company;
  void logoUrl;
  void webUrl;
  return {
    ...rest,
    ...(typeof description === "string" && description.trim()
      ? { description: description.slice(0, 280) }
      : {}),
  };
}

/**
 * Drop verbose HTTP-only blobs before sending company detail to the model.
 *
 * @param {Record<string, unknown>} detail
 * @param {{ sections?: string[] }} [options]
 */
export function shapeCompanyDeepDive(detail, options = {}) {
  if (!detail) return null;
  const requested = Array.isArray(options.sections)
    ? new Set(options.sections.map((s) => String(s).toLowerCase()))
    : null;
  const wantsFinancials = !requested || requested.has("financials");
  const wantsDividends = !requested || requested.has("dividends");
  const wantsEarnings = !requested || requested.has("earnings");

  const metrics = detail.metrics;
  const readings = catalogReadingsFromMetrics(metrics);
  const storedPrice = extractStoredCompanyPrice(detail);
  const sourceAsOf =
    toIsoTime(detail.metricsLastUpdated) ||
    toIsoTime(detail.lastUpdated) ||
    toIsoTime(detail.updatedAt) ||
    null;
  return {
    company: compactCompanyProfile(detail.company),
    listing: detail.listing
      ? {
          code: detail.listing.code,
          exchange: detail.listing.exchange,
          currency: detail.listing.currency,
          isin: detail.listing.isin,
          country: detail.listing.country || null,
          cap: detail.listing.cap ?? detail.company?.marketCap ?? null,
        }
      : null,
    // Main listing vs duplicate of a multi-listed company; null when not stored yet.
    listingRole: detail.metrics?.listingRole || null,
    highlights: detail.highlights || null,
    valuationRatios: detail.valuation || null,
    sourceAsOf,
    liquidityStamped: true,
    averageDailyDollarVolume20Usd: finiteReading(metrics?.AverageDailyDollarVolume20Usd),
    marketCapUsd: finiteReading(detail.company?.marketCapUsd ?? detail.listing?.cap),
    priceUsd: storedPrice?.limitPrice ?? null,
    metrics: readings.raw,
    percentiles: {
      sector: readings.sector,
      industry: readings.industry,
    },
    models: pickValuationModel(metrics),
    ...(wantsDividends && detail.dividends
      ? {
          dividends: {
            currency: detail.dividends.currency || null,
            lastUpdated: detail.dividends.lastUpdated || null,
            upcoming: detail.dividends.upcoming || null,
            history: Array.isArray(detail.dividends.history)
              ? detail.dividends.history.slice(-6)
              : [],
          },
        }
      : {}),
    ...(wantsFinancials && detail.financials ? { financials: detail.financials } : {}),
    ...(wantsEarnings && detail.earningsHistory
      ? {
          earningsHistory: Array.isArray(detail.earningsHistory)
            ? detail.earningsHistory.slice(0, 6)
            : detail.earningsHistory,
        }
      : {}),
  };
}
