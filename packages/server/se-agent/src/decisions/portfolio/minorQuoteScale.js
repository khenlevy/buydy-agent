import { majorCurrencyForQuote, quoteMinorUnitScale } from "@buydy/iso-business-types";

const SCALED_TECHNICAL_KEYS = ["52WeekLow", "52WeekHigh", "50DayMA", "atr14"];

function scalePositive(value, scale) {
  const n = Number(value);
  if (!Number.isFinite(n) || !(n > 0)) return value;
  return n * scale;
}

function scaleDcf(dcf, scale, major) {
  const meta = dcf.metadata || {};
  const valueCurrency = String(meta.currency || "").trim();
  const statementCurrency = String(meta.statementCurrency || meta.sourceCurrency || "").trim();
  const scaleFair = !valueCurrency || quoteMinorUnitScale(valueCurrency) !== 1;
  const scaleOriginal =
    scaleFair || !statementCurrency || quoteMinorUnitScale(statementCurrency) !== 1;
  return {
    ...dcf,
    fairValue: scaleFair ? scalePositive(dcf.fairValue, scale) : dcf.fairValue,
    currentPrice: scalePositive(dcf.currentPrice, scale),
    originalFairValue: scaleOriginal
      ? scalePositive(dcf.originalFairValue, scale)
      : dcf.originalFairValue,
    inputs: dcf.inputs
      ? {
          ...dcf.inputs,
          currentPrice: scalePositive(dcf.inputs.currentPrice, scale),
        }
      : dcf.inputs,
    metadata: {
      ...meta,
      priceCurrency: major,
      priceUnit: "major",
      ...(scaleFair && valueCurrency ? { currency: major } : {}),
    },
  };
}

function scaleTechnicals(tech, scale) {
  const scaled = { ...tech };
  for (const key of SCALED_TECHNICAL_KEYS) {
    if (tech[key] != null) scaled[key] = scalePositive(tech[key], scale);
  }
  return scaled;
}

/** Technicals still in cents or pence beside a valuation that is already in the major unit. */
function scaleTechnicalsOnly(company) {
  if (company.technicalsUnit === "major" || !company.technicals) return company;
  const scale = quoteMinorUnitScale(
    String(company.company?.currency || company.listing?.currency || "").trim()
  );
  if (scale === 1) return company;
  return {
    ...company,
    technicals: scaleTechnicals(company.technicals, scale),
    technicalsUnit: "major",
  };
}

/**
 * Old rows can still say GBX, GBp, or ZAC. Scale those per-share quotes once
 * and relabel them as GBP or ZAR. A valuation already marked `priceUnit: "major"`
 * is left alone, but the technicals beside it come straight from EODHD in the listing's
 * own unit: Johannesburg's are in cents (N91.JSE, 2026-12-17: $235.90 against a real $1.99).
 *
 * @param {object} company
 * @returns {object}
 */
export function scaleMinorQuoteCompany(company) {
  if (!company || typeof company !== "object") return company;
  const metrics = company.metrics || {};
  const dcf = metrics.valuationDCF || company.models?.dcf || {};
  const meta = dcf.metadata || {};
  if (String(meta.priceUnit || "").toLowerCase() === "major") return scaleTechnicalsOnly(company);
  const raw = String(meta.priceCurrency || company.listing?.currency || "").trim();
  const scale = quoteMinorUnitScale(raw);
  if (scale === 1) return company;
  const major = majorCurrencyForQuote(raw);
  const scaledDcf = scaleDcf(dcf, scale, major);
  return {
    ...company,
    listing: company.listing ? { ...company.listing, currency: major } : company.listing,
    technicals: scaleTechnicals(company.technicals || {}, scale),
    technicalsUnit: "major",
    metrics: { ...metrics, valuationDCF: scaledDcf },
    models: company.models?.dcf ? { ...company.models, dcf: scaledDcf } : company.models,
  };
}
