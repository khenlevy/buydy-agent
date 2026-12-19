/** Flatten an EODHD ETF fundamentals blob (+ optional catalog row) into the label match context. */

/** Finite number or null (null/"" and non-finite values are null). @param {unknown} raw */
function toNumber(raw) {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Trimmed string or null. @param {unknown} v */
const str = (v) => (v == null || v === "" ? null : String(v).trim());

/**
 * EODHD weight entry: a plain number, or an object carrying `Equity_%` / `Net_Assets_%` / `Fund_%`.
 * @param {Record<string, unknown>} obj @param {string} key
 */
function readWeight(obj, key) {
  const entry = obj?.[key];
  if (entry == null) return null;
  if (typeof entry === "object") {
    return toNumber(entry["Equity_%"] ?? entry["Net_Assets_%"] ?? entry["Fund_%"]);
  }
  return toNumber(entry);
}

/** Context field → `ETF_Data.World_Regions` key. */
const REGION_WEIGHT_FIELDS = [
  ["etfNorthAmericaWeight", "North America"],
  ["etfUnitedKingdomWeight", "United Kingdom"],
  ["etfEuropeDevelopedWeight", "Europe Developed"],
  ["etfEuropeEmergingWeight", "Europe Emerging"],
  ["etfJapanWeight", "Japan"],
  ["etfAustralasiaWeight", "Australasia"],
  ["etfAsiaDevelopedWeight", "Asia Developed"],
  ["etfAsiaEmergingWeight", "Asia Emerging"],
  ["etfLatinAmericaWeight", "Latin America"],
  ["etfAfricaMiddleEastWeight", "Africa/Middle East"],
];

/** Context field → `ETF_Data.Sector_Weights` key. */
const SECTOR_WEIGHT_FIELDS = [
  ["etfTechnologyWeight", "Technology"],
  ["etfHealthcareWeight", "Healthcare"],
  ["etfFinancialServicesWeight", "Financial Services"],
  ["etfEnergyWeight", "Energy"],
  ["etfIndustrialsWeight", "Industrials"],
  ["etfConsumerCyclicalsWeight", "Consumer Cyclicals"],
  ["etfConsumerDefensiveWeight", "Consumer Defensive"],
  ["etfUtilitiesWeight", "Utilities"],
  ["etfRealEstateWeight", "Real Estate"],
  ["etfCommunicationServicesWeight", "Communication Services"],
  ["etfBasicMaterialsWeight", "Basic Materials"],
];

/** Context field → `ETF_Data.Asset_Allocation` key. */
const ALLOCATION_FIELDS = [
  ["etfStockUsNetAssets", "Stock US"],
  ["etfStockNonUsNetAssets", "Stock non-US"],
  ["etfBondNetAssets", "Bond"],
  ["etfCashNetAssets", "Cash"],
  ["etfOtherNetAssets", "Other"],
];

/** Context field → `ETF_Data.Market_Capitalisation` key (plain numbers). */
const MARKET_CAP_FIELDS = [
  ["etfMegaCapWeight", "Mega"],
  ["etfBigCapWeight", "Big"],
  ["etfMidCapWeight", "Medium"],
  ["etfSmallCapWeight", "Small"],
  ["etfMicroCapWeight", "Micro"],
];

/** @param {Record<string, unknown>} source @param {string[][]} fields @param {Function} read */
const readFields = (source, fields, read) =>
  Object.fromEntries(fields.map(([field, key]) => [field, read(source, key)]));

/**
 * Build flat match context from EODHD fundamentals blob (+ optional catalog).
 * @param {object} [fundamentalsDoc]
 * @param {object} [catalogEntry]
 */
export function buildEtfMatchContext(fundamentalsDoc, catalogEntry) {
  const f = fundamentalsDoc?.fundamentals || fundamentalsDoc || {};
  const etf = f.ETF_Data || {};
  const general = f.General || {};
  const allocation = readFields(etf.Asset_Allocation || {}, ALLOCATION_FIELDS, readWeight);
  const bondNet = allocation.etfBondNetAssets;

  return {
    etfCategory: str(general.Category),
    etfIndexName: str(etf.Index_Name),
    etfDescription: str(general.Description),
    etfCompanyName: str(etf.Company_Name) || str(catalogEntry?.name),
    etfDomicile: str(etf.Domicile),
    dividendYield: toNumber(etf.Yield),
    etfExpenseRatio: toNumber(etf.NetExpenseRatio),
    etfSustainabilityRating: toNumber((etf.MorningStar || {}).Sustainability_Ratio),
    ...readFields(etf.World_Regions || {}, REGION_WEIGHT_FIELDS, readWeight),
    ...readFields(etf.Sector_Weights || {}, SECTOR_WEIGHT_FIELDS, readWeight),
    ...allocation,
    ...readFields(etf.Market_Capitalisation || {}, MARKET_CAP_FIELDS, (cap, key) =>
      toNumber(cap[key])
    ),
    // Duration only means something for funds that actually hold bonds.
    etfEffectiveDuration:
      bondNet != null && bondNet > 0
        ? readWeight(etf.Fixed_Income || {}, "EffectiveDuration")
        : null,
    exchange: str(catalogEntry?.exchange),
    listingExchange: str(catalogEntry?.listingExchange || "US"),
    name: str(catalogEntry?.name || general.Name),
    symbol: str(fundamentalsDoc?.symbol || catalogEntry?.symbol),
    etfGeneralType: str(general.Type),
  };
}
