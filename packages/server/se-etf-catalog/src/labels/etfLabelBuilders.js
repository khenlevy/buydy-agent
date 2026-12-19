/** @typedef {'geography'|'assetClass'|'bondSubtype'|'sector'|'theme'|'style'|'capSize'|'issuer'|'index'|'strategy'} EtfLabelGroupId */

/**
 * @typedef {object} EtfLabelMatchRule
 * @property {string} field
 * @property {'eq'|'contains'|'gte'|'lte'|'gt'|'lt'|'in'} op
 * @property {unknown} value
 */

/**
 * @typedef {object} EtfLabelDefinition
 * @property {string} id
 * @property {string} displayName
 * @property {EtfLabelGroupId} group
 * @property {boolean} [featured]
 * @property {number} [popularity]
 * @property {string[]} [searchTerms]
 * @property {EtfLabelMatchRule[]} matchRules
 * @property {string[]} columns
 * @property {Array<{ field: string, op: string, value: unknown }>} filters
 */

export const GEO_COLS = [
  "etfDomicile",
  "etfNorthAmericaWeight",
  "etfEuropeDevelopedWeight",
  "etfAsiaEmergingWeight",
  "etfAsiaDevelopedWeight",
  "etfJapanWeight",
  "etfLatinAmericaWeight",
  "etfUnitedKingdomWeight",
  "etfAustralasiaWeight",
];
export const SECTOR_COLS = [
  "etfTechnologyWeight",
  "etfHealthcareWeight",
  "etfFinancialServicesWeight",
  "etfEnergyWeight",
  "etfIndustrialsWeight",
  "etfConsumerCyclicalsWeight",
  "etfConsumerDefensiveWeight",
  "etfUtilitiesWeight",
  "etfRealEstateWeight",
  "etfCommunicationServicesWeight",
  "etfBasicMaterialsWeight",
];
export const ALLOC_COLS = [
  "etfStockUsNetAssets",
  "etfStockNonUsNetAssets",
  "etfBondNetAssets",
  "etfCashNetAssets",
  "etfOtherNetAssets",
];
export const BOND_COLS = [
  "etfYieldToMaturity",
  "etfEffectiveDuration",
  "etfModifiedDuration",
  "etfEffectiveMaturity",
  "etfCoupon",
  "dividendYield",
];
export const STYLE_COLS = [
  "etfCategory",
  "etfIndexName",
  "dividendYield",
  "etfExpenseRatio",
  "etfAverageMktCap",
];
export const CAP_COLS = [
  "etfMegaCapWeight",
  "etfBigCapWeight",
  "etfMidCapWeight",
  "etfSmallCapWeight",
  "etfMicroCapWeight",
];
export const ISSUER_COLS = ["etfCompanyName", "etfExpenseRatio", "marketCap"];
export const INDEX_COLS = ["etfIndexName", "etfCategory", "marketCap"];

/** @type {Record<EtfLabelGroupId, { id: EtfLabelGroupId, displayName: string }>} */
export const ETF_LABEL_GROUPS = {
  geography: { id: "geography", displayName: "Geography" },
  assetClass: { id: "assetClass", displayName: "Asset class" },
  bondSubtype: { id: "bondSubtype", displayName: "Bond type" },
  sector: { id: "sector", displayName: "Sector" },
  theme: { id: "theme", displayName: "Theme" },
  style: { id: "style", displayName: "Style" },
  capSize: { id: "capSize", displayName: "Cap size" },
  issuer: { id: "issuer", displayName: "Issuer" },
  index: { id: "index", displayName: "Index / benchmark" },
  strategy: { id: "strategy", displayName: "Strategy" },
};

/**
 * @param {string} id
 * @param {string} displayName
 * @param {EtfLabelGroupId} group
 * @param {Omit<EtfLabelDefinition, 'id'|'displayName'|'group'>} rest
 * @returns {EtfLabelDefinition}
 */
export function defineLabel(id, displayName, group, rest) {
  const filters = rest.filters ?? [{ field: "computedLabels", op: "in", value: [id] }];
  return { id, displayName, group, filters, ...rest };
}

/** @param {string} id */
export function computedLabelFilter(id) {
  return [{ field: "computedLabels", op: "in", value: [id] }];
}

/**
 * @param {string} id
 * @param {string} displayName
 * @param {EtfLabelMatchRule[]} matchRules
 * @param {Partial<EtfLabelDefinition>} [extra]
 */
export function themeLabel(id, displayName, matchRules, extra = {}) {
  return defineLabel(id, displayName, "theme", {
    matchRules,
    columns: extra.columns ?? ["etfIndexName", "etfDescription", "etfCategory"],
    searchTerms: extra.searchTerms,
    featured: extra.featured,
    popularity: extra.popularity,
    filters: computedLabelFilter(id),
  });
}

/**
 * @param {string} id
 * @param {string} displayName
 * @param {string[]} indexNeedles
 * @param {Partial<EtfLabelDefinition>} [extra]
 */
export function indexLabel(id, displayName, indexNeedles, extra = {}) {
  const indexContains = (field) =>
    indexNeedles.map((value) => ({
      field,
      op: /** @type {'contains'} */ ("contains"),
      value,
    }));
  return defineLabel(id, displayName, "index", {
    matchRules: [...indexContains("etfIndexName"), ...indexContains("name")],
    columns: INDEX_COLS,
    searchTerms: extra.searchTerms ?? indexNeedles,
    featured: extra.featured,
    popularity: extra.popularity,
    filters: computedLabelFilter(id),
  });
}

/**
 * @param {string} id
 * @param {string} displayName
 * @param {string[]} needles - category / index / description
 * @param {Partial<EtfLabelDefinition>} [extra]
 */
export function countryLabel(id, displayName, needles, extra = {}) {
  const terms = extra.searchTerms ?? needles;
  const textContains = (field) =>
    needles.map((value) => ({
      field,
      op: /** @type {'contains'} */ ("contains"),
      value,
    }));
  return defineLabel(id, displayName, "geography", {
    matchRules: [
      ...textContains("etfCategory"),
      ...textContains("etfIndexName"),
      ...textContains("name"),
      ...textContains("etfDescription"),
      ...(extra.matchRules ?? []),
    ],
    columns: extra.columns ?? GEO_COLS,
    searchTerms: terms,
    featured: extra.featured,
    popularity: extra.popularity,
    filters: computedLabelFilter(id),
  });
}
