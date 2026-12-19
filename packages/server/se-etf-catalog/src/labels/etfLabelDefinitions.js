import { ETF_CATALOG_LABELS } from "./etfLabelCatalog.js";
import {
  ROOT_CATEGORY_LABELS,
  buildFullLabelRegistry,
  buildTaxonomyIndex,
  normalizeComputedLabel,
  validateTaxonomy,
} from "./etfLabelTaxonomy.js";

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
 * @property {EtfLabelMatchRule[]} matchRules
 * @property {string[]} columns
 * @property {Array<{ field: string, op: string, value: unknown }>} filters
 */

const GEO_COLS = [
  "etfDomicile",
  "etfNorthAmericaWeight",
  "etfEuropeDevelopedWeight",
  "etfAsiaEmergingWeight",
  "etfAsiaDevelopedWeight",
  "etfJapanWeight",
  "etfLatinAmericaWeight",
];
const SECTOR_COLS = [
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
const ALLOC_COLS = [
  "etfStockUsNetAssets",
  "etfStockNonUsNetAssets",
  "etfBondNetAssets",
  "etfCashNetAssets",
  "etfOtherNetAssets",
];
const BOND_COLS = [
  "etfYieldToMaturity",
  "etfEffectiveDuration",
  "etfModifiedDuration",
  "etfEffectiveMaturity",
  "etfCoupon",
  "dividendYield",
];
const STYLE_COLS = [
  "etfCategory",
  "etfIndexName",
  "dividendYield",
  "etfExpenseRatio",
  "etfAverageMktCap",
];
const CAP_COLS = [
  "etfMegaCapWeight",
  "etfBigCapWeight",
  "etfMidCapWeight",
  "etfSmallCapWeight",
  "etfMicroCapWeight",
];

/**
 * @param {string} id
 * @param {string} displayName
 * @param {EtfLabelGroupId} group
 * @param {Omit<EtfLabelDefinition, 'id'|'displayName'|'group'>} rest
 * @returns {EtfLabelDefinition}
 */
function defineLabel(id, displayName, group, rest) {
  return { id, displayName, group, ...rest };
}

/** Default popularity for core labels (drives featured row when `featured` unset). */
const CORE_LABEL_POPULARITY = {
  us: 98,
  china: 76,
  india: 72,
  japan: 68,
  europe: 70,
  "emerging-markets": 84,
  global: 65,
  equity: 80,
  bonds: 82,
  commodities: 74,
  "real-estate": 70,
  technology: 90,
  healthcare: 62,
  financials: 58,
  energy: 60,
  dividend: 86,
  esg: 68,
  "clean-energy": 66,
  gold: 78,
  crypto: 75,
  semiconductors: 72,
  ai: 70,
  "large-cap": 88,
  "small-cap": 76,
  ishares: 55,
  vanguard: 58,
  spdr: 52,
};

/** @type {EtfLabelDefinition[]} */
const CORE_ETF_LABEL_DEFINITIONS = [
  // --- Geography ---
  defineLabel("us", "US", "geography", {
    matchRules: [
      { field: "listingExchange", op: "eq", value: "US" },
      { field: "etfCategory", op: "contains", value: "US" },
      {
        field: "etfCategory",
        op: "in",
        value: ["Large Blend", "Large Growth", "Large Value", "Small Blend"],
      },
      { field: "etfNorthAmericaWeight", op: "gte", value: 70 },
      { field: "etfIndexName", op: "contains", value: "S&P" },
      { field: "etfIndexName", op: "contains", value: "Russell" },
    ],
    columns: [...GEO_COLS, "etfCategory", "etfIndexName"],
    filters: [{ field: "computedLabels", op: "in", value: ["us"] }],
  }),
  defineLabel("china", "China", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "China" },
      { field: "etfCategory", op: "eq", value: "Greater China Region" },
      { field: "etfIndexName", op: "contains", value: "China" },
      { field: "name", op: "contains", value: "China" },
      { field: "etfDescription", op: "contains", value: "China" },
    ],
    columns: [...GEO_COLS, "etfCategory"],
    filters: [{ field: "computedLabels", op: "in", value: ["china"] }],
  }),
  defineLabel("india", "India", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "India" },
      { field: "etfIndexName", op: "contains", value: "India" },
    ],
    columns: [...GEO_COLS, "etfCategory"],
    filters: [{ field: "computedLabels", op: "in", value: ["india"] }],
  }),
  defineLabel("japan", "Japan", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Japan" },
      { field: "etfJapanWeight", op: "gte", value: 40 },
      { field: "etfIndexName", op: "contains", value: "Japan" },
    ],
    columns: [...GEO_COLS, "etfJapanWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["japan"] }],
  }),
  defineLabel("europe", "Europe", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Europe" },
      { field: "etfEuropeDevelopedWeight", op: "gte", value: 40 },
      { field: "etfIndexName", op: "contains", value: "Europe" },
      { field: "etfIndexName", op: "contains", value: "STOXX" },
    ],
    columns: [...GEO_COLS, "etfEuropeDevelopedWeight", "etfEuropeEmergingWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["europe"] }],
  }),
  defineLabel("uk", "UK", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "United Kingdom" },
      { field: "etfUnitedKingdomWeight", op: "gte", value: 40 },
      { field: "etfIndexName", op: "contains", value: "FTSE" },
    ],
    columns: [...GEO_COLS, "etfUnitedKingdomWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["uk"] }],
  }),
  defineLabel("latin-america", "Latin America", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Latin America" },
      { field: "etfLatinAmericaWeight", op: "gte", value: 40 },
    ],
    columns: [...GEO_COLS, "etfLatinAmericaWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["latin-america"] }],
  }),
  defineLabel("pacific-ex-japan", "Pacific ex-Japan", "geography", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Pacific/Asia ex-Japan Stk" },
      { field: "etfAustralasiaWeight", op: "gte", value: 30 },
      { field: "etfAsiaDevelopedWeight", op: "gte", value: 40 },
    ],
    columns: [...GEO_COLS, "etfAustralasiaWeight", "etfAsiaDevelopedWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["pacific-ex-japan"] }],
  }),
  defineLabel("emerging-markets", "Emerging markets", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Emerging" },
      { field: "etfCategory", op: "eq", value: "Diversified Emerging Mkts" },
      { field: "etfIndexName", op: "contains", value: "Emerging" },
    ],
    columns: [...GEO_COLS, "etfAsiaEmergingWeight", "etfLatinAmericaWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["emerging-markets"] }],
  }),
  defineLabel("global", "Global / International", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Global" },
      { field: "etfCategory", op: "contains", value: "Foreign" },
      { field: "etfCategory", op: "contains", value: "International" },
      { field: "etfIndexName", op: "contains", value: "MSCI World" },
      { field: "etfIndexName", op: "contains", value: "MSCI ACWI" },
    ],
    columns: [...GEO_COLS, "etfCategory", "etfIndexName"],
    filters: [{ field: "computedLabels", op: "in", value: ["global"] }],
  }),

  // --- Asset class ---
  defineLabel("equity", "Equity", "assetClass", {
    matchRules: [
      { field: "etfStockUsNetAssets", op: "gte", value: 40 },
      { field: "etfStockNonUsNetAssets", op: "gte", value: 40 },
      { field: "etfCategory", op: "contains", value: "Stock" },
      { field: "etfCategory", op: "contains", value: "Blend" },
      { field: "etfCategory", op: "contains", value: "Growth" },
      { field: "etfCategory", op: "contains", value: "Value" },
    ],
    columns: [...ALLOC_COLS, "etfCategory"],
    filters: [{ field: "computedLabels", op: "in", value: ["equity"] }],
  }),
  defineLabel("bonds", "Bonds", "assetClass", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Bond" },
      { field: "etfCategory", op: "eq", value: "Target Maturity" },
      { field: "etfBondNetAssets", op: "gte", value: 50 },
      { field: "name", op: "contains", value: "iBonds" },
      { field: "name", op: "contains", value: "BulletShares" },
    ],
    columns: [...ALLOC_COLS, ...BOND_COLS],
    filters: [{ field: "computedLabels", op: "in", value: ["bonds"] }],
  }),
  defineLabel("commodities", "Commodities", "assetClass", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Commodities" },
      { field: "etfIndexName", op: "contains", value: "Gold" },
      { field: "etfIndexName", op: "contains", value: "Commodity" },
    ],
    columns: [...ALLOC_COLS, "etfCategory", "etfIndexName"],
    filters: [{ field: "computedLabels", op: "in", value: ["commodities"] }],
  }),
  defineLabel("real-estate", "Real estate", "assetClass", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Real Estate" },
      { field: "etfRealEstateWeight", op: "gte", value: 30 },
    ],
    columns: [...ALLOC_COLS, "etfRealEstateWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["real-estate"] }],
  }),
  defineLabel("multi-asset", "Multi-asset", "assetClass", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Allocation" },
      { field: "etfCategory", op: "contains", value: "Target Date" },
    ],
    columns: [...ALLOC_COLS],
    filters: [{ field: "computedLabels", op: "in", value: ["multi-asset"] }],
  }),

  // --- Bond subtypes ---
  defineLabel("corporate-bond", "Corporate bonds", "bondSubtype", {
    matchRules: [{ field: "etfCategory", op: "eq", value: "Corporate Bond" }],
    columns: BOND_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["corporate-bond"] }],
  }),
  defineLabel("high-yield", "High yield", "bondSubtype", {
    matchRules: [{ field: "etfCategory", op: "eq", value: "High Yield Bond" }],
    columns: BOND_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["high-yield"] }],
  }),
  defineLabel("government", "Government / Treasury", "bondSubtype", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Government" },
      { field: "etfIndexName", op: "contains", value: "Treasury" },
    ],
    columns: BOND_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["government"] }],
  }),
  defineLabel("inflation-protected", "Inflation protected", "bondSubtype", {
    matchRules: [{ field: "etfCategory", op: "eq", value: "Inflation-Protected Bond" }],
    columns: BOND_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["inflation-protected"] }],
  }),
  defineLabel("em-bonds", "EM bonds", "bondSubtype", {
    matchRules: [{ field: "etfCategory", op: "eq", value: "Emerging Markets Bond" }],
    columns: BOND_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["em-bonds"] }],
  }),
  defineLabel("global-bond", "Global bonds", "bondSubtype", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Global Bond" },
      { field: "etfCategory", op: "eq", value: "Intermediate Core Bond" },
    ],
    columns: BOND_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["global-bond"] }],
  }),

  // --- Sector ---
  defineLabel("technology", "Technology", "sector", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Technology" },
      { field: "etfTechnologyWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["technology"] }],
  }),
  defineLabel("healthcare", "Healthcare", "sector", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Health" },
      { field: "etfHealthcareWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["healthcare"] }],
  }),
  defineLabel("financials", "Financials", "sector", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Financial" },
      { field: "etfFinancialServicesWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["financials"] }],
  }),
  defineLabel("energy", "Energy", "sector", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Equity Energy" },
      { field: "etfEnergyWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["energy"] }],
  }),
  defineLabel("industrials", "Industrials", "sector", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Industrials" },
      { field: "etfIndustrialsWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["industrials"] }],
  }),
  defineLabel("consumer-cyclical", "Consumer cyclical", "sector", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Consumer Cyclical" },
      { field: "etfConsumerCyclicalsWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["consumer-cyclical"] }],
  }),
  defineLabel("consumer-defensive", "Consumer defensive", "sector", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Consumer Defensive" },
      { field: "etfConsumerDefensiveWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["consumer-defensive"] }],
  }),
  defineLabel("utilities", "Utilities", "sector", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Utilities" },
      { field: "etfUtilitiesWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["utilities"] }],
  }),
  defineLabel("communications", "Communications", "sector", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Communications" },
      { field: "etfCommunicationServicesWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["communications"] }],
  }),
  defineLabel("materials", "Materials / Natural resources", "sector", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Natural Resources" },
      { field: "etfCategory", op: "contains", value: "Basic Materials" },
      { field: "etfBasicMaterialsWeight", op: "gte", value: 30 },
    ],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["materials"] }],
  }),
  defineLabel("sector-real-estate", "Real estate sector", "sector", {
    matchRules: [{ field: "etfRealEstateWeight", op: "gte", value: 30 }],
    columns: SECTOR_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["sector-real-estate"] }],
  }),

  // --- Theme ---
  defineLabel("ai", "AI / Robotics", "theme", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "AI" },
      { field: "etfIndexName", op: "contains", value: "Artificial" },
      { field: "etfIndexName", op: "contains", value: "Robotics" },
      { field: "etfDescription", op: "contains", value: "artificial intelligence" },
    ],
    columns: ["etfIndexName", "etfDescription", "etfCategory"],
    filters: [{ field: "computedLabels", op: "in", value: ["ai"] }],
  }),
  defineLabel("crypto", "Crypto / Blockchain", "theme", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Digital Asset" },
      { field: "etfIndexName", op: "contains", value: "Bitcoin" },
      { field: "etfIndexName", op: "contains", value: "Crypto" },
      { field: "etfIndexName", op: "contains", value: "Blockchain" },
      { field: "etfDescription", op: "contains", value: "bitcoin" },
      { field: "etfDescription", op: "contains", value: "cryptocurrency" },
      { field: "name", op: "cryptoTheme", value: true },
    ],
    columns: ["etfIndexName", "etfDescription", "etfCategory"],
    searchTerms: ["Bitcoin", "Ethereum", "Solana", "Blockchain", "Digital Assets"],
    filters: [{ field: "computedLabels", op: "in", value: ["crypto"] }],
  }),
  defineLabel("gold", "Gold / Precious metals", "theme", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Equity Precious Metals" },
      { field: "etfIndexName", op: "contains", value: "Gold" },
      { field: "etfIndexName", op: "contains", value: "Precious" },
    ],
    columns: ["etfIndexName", "etfCategory", "etfReturn1Y"],
    filters: [{ field: "computedLabels", op: "in", value: ["gold"] }],
  }),
  defineLabel("clean-energy", "Clean energy / ESG", "theme", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Clean" },
      { field: "etfIndexName", op: "contains", value: "Solar" },
      { field: "etfIndexName", op: "contains", value: "ESG" },
      { field: "etfSustainabilityRating", op: "gte", value: 3 },
    ],
    columns: ["etfIndexName", "etfSustainabilityRating", "etfCategory"],
    filters: [{ field: "computedLabels", op: "in", value: ["clean-energy"] }],
  }),
  defineLabel("infrastructure", "Infrastructure", "theme", {
    matchRules: [
      { field: "etfCategory", op: "eq", value: "Infrastructure" },
      { field: "etfIndexName", op: "contains", value: "Infrastructure" },
    ],
    columns: ["etfIndexName", "etfCategory"],
    filters: [{ field: "computedLabels", op: "in", value: ["infrastructure"] }],
  }),
  defineLabel("semiconductors", "Semiconductors", "theme", {
    matchRules: [
      // EODHD Index_Name is often empty (SOXX, SMH), so the fund name counts too.
      { field: "name", op: "contains", value: "Semiconductor" },
      { field: "etfIndexName", op: "contains", value: "Semiconductor" },
      { field: "etfIndexName", op: "contains", value: "SMH" },
      { field: "etfDescription", op: "contains", value: "semiconductor" },
    ],
    columns: ["etfIndexName", "etfTechnologyWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["semiconductors"] }],
  }),
  defineLabel("biotech", "Biotech / Genomics", "theme", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Biotech" },
      { field: "etfIndexName", op: "contains", value: "Genomic" },
      { field: "etfDescription", op: "contains", value: "biotech" },
    ],
    columns: ["etfIndexName", "etfHealthcareWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["biotech"] }],
  }),
  defineLabel("cloud", "Cloud computing", "theme", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Cloud" },
      { field: "etfDescription", op: "contains", value: "cloud" },
    ],
    columns: ["etfIndexName", "etfTechnologyWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["cloud"] }],
  }),
  defineLabel("ev", "Electric vehicles", "theme", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Electric" },
      { field: "etfIndexName", op: "contains", value: "EV" },
      { field: "etfDescription", op: "contains", value: "electric vehicle" },
    ],
    columns: ["etfIndexName", "etfConsumerCyclicalsWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["ev"] }],
  }),
  defineLabel("cybersecurity", "Cybersecurity", "theme", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Cyber" },
      { field: "etfDescription", op: "contains", value: "cybersecurity" },
    ],
    columns: ["etfIndexName", "etfTechnologyWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["cybersecurity"] }],
  }),
  defineLabel("water", "Water", "theme", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Water" },
      { field: "etfDescription", op: "contains", value: "water" },
    ],
    columns: ["etfIndexName", "etfUtilitiesWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["water"] }],
  }),
  defineLabel("defense", "Defense / Aerospace", "theme", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Defense" },
      { field: "etfIndexName", op: "contains", value: "Aerospace" },
      { field: "etfDescription", op: "contains", value: "defense" },
    ],
    columns: ["etfIndexName", "etfIndustrialsWeight"],
    filters: [{ field: "computedLabels", op: "in", value: ["defense"] }],
  }),

  // --- Style ---
  defineLabel("growth", "Growth", "style", {
    matchRules: [{ field: "etfCategory", op: "contains", value: "Growth" }],
    columns: STYLE_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["growth"] }],
  }),
  defineLabel("value", "Value", "style", {
    matchRules: [{ field: "etfCategory", op: "contains", value: "Value" }],
    columns: STYLE_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["value"] }],
  }),
  defineLabel("blend", "Blend", "style", {
    matchRules: [{ field: "etfCategory", op: "contains", value: "Blend" }],
    columns: STYLE_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["blend"] }],
  }),
  defineLabel("dividend", "Dividend / Income", "style", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Dividend" },
      { field: "dividendYield", op: "gte", value: 0.02 },
      { field: "etfIndexName", op: "contains", value: "Dividend" },
    ],
    columns: ["dividendYield", "etfDividendFrequency", "etfExpenseRatio", ...STYLE_COLS],
    filters: [{ field: "computedLabels", op: "in", value: ["dividend"] }],
  }),
  defineLabel("leveraged", "Leveraged / Inverse", "style", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Leveraged" },
      { field: "etfCategory", op: "contains", value: "Trading" },
      { field: "name", op: "leveragedInverse", value: true },
    ],
    columns: STYLE_COLS,
    searchTerms: ["2x", "3x", "Ultra", "Inverse", "Leveraged", "Bear", "Bull"],
    filters: [{ field: "computedLabels", op: "in", value: ["leveraged"] }],
  }),
  defineLabel("options-based", "Options-based", "strategy", {
    matchRules: [{ field: "name", op: "optionsBased", value: true }],
    columns: [...STYLE_COLS, "etfDescription"],
    searchTerms: [
      "Covered call",
      "BuyWrite",
      "Option income",
      "Premium income",
      "Derivative",
      "Options strategy",
    ],
    featured: true,
    popularity: 58,
    filters: [{ field: "computedLabels", op: "in", value: ["options-based"] }],
  }),
  defineLabel("major-index", "Major index benchmark", "index", {
    matchRules: [{ field: "name", op: "majorIndexLike", value: true }],
    columns: [],
    searchTerms: [
      "S&P 500",
      "Nasdaq",
      "Russell",
      "Dow Jones",
      "MSCI",
      "FTSE",
      "STOXX",
      "DAX",
      "Nikkei",
      "TOPIX",
      "Hang Seng",
      "Sensex",
      "ASX",
      "TSX",
    ],
    featured: true,
    popularity: 86,
    filters: [{ field: "computedLabels", op: "in", value: ["major-index"] }],
  }),
  defineLabel("esg", "ESG / Sustainable", "style", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "ESG" },
      { field: "etfIndexName", op: "contains", value: "Sustainable" },
      { field: "etfSustainabilityRating", op: "gte", value: 3 },
    ],
    columns: ["etfSustainabilityRating", "etfIndexName", "etfCategory"],
    filters: [{ field: "computedLabels", op: "in", value: ["esg"] }],
  }),

  // --- Cap size ---
  defineLabel("large-cap", "Large cap", "capSize", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Large" },
      { field: "etfMegaCapWeight", op: "gte", value: 30 },
      { field: "etfBigCapWeight", op: "gte", value: 30 },
    ],
    columns: CAP_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["large-cap"] }],
  }),
  defineLabel("mid-cap", "Mid cap", "capSize", {
    matchRules: [{ field: "etfMidCapWeight", op: "gte", value: 30 }],
    columns: CAP_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["mid-cap"] }],
  }),
  defineLabel("small-cap", "Small cap", "capSize", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Small" },
      { field: "etfSmallCapWeight", op: "gte", value: 30 },
    ],
    columns: CAP_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["small-cap"] }],
  }),
  defineLabel("mega-cap", "Mega cap", "capSize", {
    matchRules: [{ field: "etfMegaCapWeight", op: "gte", value: 50 }],
    columns: CAP_COLS,
    filters: [{ field: "computedLabels", op: "in", value: ["mega-cap"] }],
  }),

  // --- Issuer ---
  defineLabel("ishares", "iShares", "issuer", {
    matchRules: [{ field: "etfCompanyName", op: "contains", value: "iShares" }],
    columns: ["etfCompanyName", "etfExpenseRatio", "marketCap"],
    filters: [{ field: "computedLabels", op: "in", value: ["ishares"] }],
  }),
  defineLabel("vanguard", "Vanguard", "issuer", {
    matchRules: [{ field: "etfCompanyName", op: "contains", value: "Vanguard" }],
    columns: ["etfCompanyName", "etfExpenseRatio", "marketCap"],
    filters: [{ field: "computedLabels", op: "in", value: ["vanguard"] }],
  }),
  defineLabel("spdr", "SPDR / State Street", "issuer", {
    matchRules: [
      { field: "etfCompanyName", op: "contains", value: "State Street" },
      { field: "etfCompanyName", op: "contains", value: "SPDR" },
    ],
    columns: ["etfCompanyName", "etfExpenseRatio", "marketCap"],
    filters: [{ field: "computedLabels", op: "in", value: ["spdr"] }],
  }),
  defineLabel("invesco", "Invesco", "issuer", {
    matchRules: [{ field: "etfCompanyName", op: "contains", value: "Invesco" }],
    columns: ["etfCompanyName", "etfExpenseRatio", "marketCap"],
    filters: [{ field: "computedLabels", op: "in", value: ["invesco"] }],
  }),
  defineLabel("schwab", "Schwab", "issuer", {
    matchRules: [{ field: "etfCompanyName", op: "contains", value: "Schwab" }],
    columns: ["etfCompanyName", "etfExpenseRatio", "marketCap"],
    filters: [{ field: "computedLabels", op: "in", value: ["schwab"] }],
  }),
  defineLabel("wisdomtree", "WisdomTree", "issuer", {
    matchRules: [{ field: "etfCompanyName", op: "contains", value: "WisdomTree" }],
    columns: ["etfCompanyName", "etfExpenseRatio", "marketCap"],
    filters: [{ field: "computedLabels", op: "in", value: ["wisdomtree"] }],
  }),
  defineLabel("global-x", "Global X", "issuer", {
    matchRules: [{ field: "etfCompanyName", op: "contains", value: "Global X" }],
    columns: ["etfCompanyName", "etfExpenseRatio", "marketCap"],
    filters: [{ field: "computedLabels", op: "in", value: ["global-x"] }],
  }),
  defineLabel("first-trust", "First Trust", "issuer", {
    matchRules: [{ field: "etfCompanyName", op: "contains", value: "First Trust" }],
    columns: ["etfCompanyName", "etfExpenseRatio", "marketCap"],
    filters: [{ field: "computedLabels", op: "in", value: ["first-trust"] }],
  }),
];

/**
 * @param {EtfLabelDefinition[]} core
 * @param {EtfLabelDefinition[]} catalog
 * @returns {EtfLabelDefinition[]}
 */
function mergeLabelDefinitions(core, catalog) {
  const seen = new Set(core.map((l) => l.id));
  const enrichedCore = core.map((label) => {
    const popularity = label.popularity ?? CORE_LABEL_POPULARITY[label.id] ?? 0;
    return {
      ...label,
      popularity,
      featured: label.featured ?? popularity >= 70,
      searchTerms: label.searchTerms ?? [],
    };
  });
  const extra = catalog.filter((label) => !seen.has(label.id));
  return [...enrichedCore, ...extra];
}

const MERGED_COMPUTED_LABELS = mergeLabelDefinitions(
  CORE_ETF_LABEL_DEFINITIONS,
  ETF_CATALOG_LABELS
);

/** Computed labels only — used by matching engine */
export const ETF_LABEL_DEFINITIONS = MERGED_COMPUTED_LABELS.map(normalizeComputedLabel);

/** Full registry including root category labels */
export const ALL_ETF_LABEL_NODES = buildFullLabelRegistry(MERGED_COMPUTED_LABELS);

const TAXONOMY_INDEX = buildTaxonomyIndex(ALL_ETF_LABEL_NODES);
validateTaxonomy(ALL_ETF_LABEL_NODES, TAXONOMY_INDEX);

export { ROOT_CATEGORY_LABELS, TAXONOMY_INDEX };

/** Pre-built label combinations for US investors (replaces old view presets). */
export const ETF_LABEL_QUICK_VIEWS = [
  {
    id: "buy-the-dip",
    labelKey: "etf.quickView.buyTheDip",
    descriptionKey: "etf.quickView.buyTheDip.description",
    labels: ["equity"],
    sorts: [
      { field: "DrawdownFrom52WHigh", order: "asc" },
      { field: "etfReturnYTD", order: "desc" },
      { field: "marketCap", order: "desc" },
    ],
    sort: "DrawdownFrom52WHigh",
    order: "asc",
  },
  {
    id: "sp500-total-market",
    labelKey: "etf.quickView.sp500",
    descriptionKey: "etf.quickView.sp500.description",
    labels: ["us", "large-cap", "equity"],
    sort: "marketCap",
    order: "desc",
  },
  {
    id: "tech-innovation",
    labelKey: "etf.quickView.techInnovation",
    descriptionKey: "etf.quickView.techInnovation.description",
    labels: ["technology", "us"],
    sorts: [
      { field: "etfReturnYTD", order: "desc" },
      { field: "PriceChange3M", order: "desc" },
      { field: "marketCap", order: "desc" },
    ],
    sort: "etfReturnYTD",
    order: "desc",
  },
  {
    id: "dividend-income",
    labelKey: "etf.quickView.dividendIncome",
    descriptionKey: "etf.quickView.dividendIncome.description",
    labels: ["dividend", "equity"],
    sorts: [
      { field: "dividendYield", order: "desc" },
      { field: "etfExpenseRatio", order: "asc" },
      { field: "marketCap", order: "desc" },
    ],
    sort: "dividendYield",
    order: "desc",
  },
  {
    id: "emerging-markets-view",
    labelKey: "etf.quickView.emergingMarkets",
    descriptionKey: "etf.quickView.emergingMarkets.description",
    labels: ["emerging-markets"],
    sort: "marketCap",
    order: "desc",
  },
  {
    id: "china-focus",
    labelKey: "etf.quickView.chinaFocus",
    descriptionKey: "etf.quickView.chinaFocus.description",
    labels: ["china"],
    sort: "marketCap",
    order: "desc",
  },
  {
    id: "bonds-fixed-income",
    labelKey: "etf.quickView.bonds",
    descriptionKey: "etf.quickView.bonds.description",
    labels: ["bonds"],
    sort: "dividendYield",
    order: "desc",
  },
  {
    id: "gold-commodities",
    labelKey: "etf.quickView.goldCommodities",
    descriptionKey: "etf.quickView.goldCommodities.description",
    labels: ["commodities", "gold"],
    sort: "etfReturn1Y",
    order: "desc",
  },
  {
    id: "international-developed",
    labelKey: "etf.quickView.internationalDeveloped",
    descriptionKey: "etf.quickView.internationalDeveloped.description",
    labels: ["europe", "japan"],
    sort: "marketCap",
    order: "desc",
  },
  {
    id: "small-cap-opportunities",
    labelKey: "etf.quickView.smallCap",
    descriptionKey: "etf.quickView.smallCap.description",
    labels: ["small-cap", "equity"],
    sort: "etfReturn1Y",
    order: "desc",
  },
  {
    id: "esg-clean-energy",
    labelKey: "etf.quickView.esgCleanEnergy",
    descriptionKey: "etf.quickView.esgCleanEnergy.description",
    labels: ["esg", "clean-energy"],
    sort: "marketCap",
    order: "desc",
  },
  {
    id: "real-estate-view",
    labelKey: "etf.quickView.realEstate",
    descriptionKey: "etf.quickView.realEstate.description",
    labels: ["real-estate"],
    sort: "dividendYield",
    order: "desc",
  },
  {
    id: "india-growth",
    labelKey: "etf.quickView.indiaGrowth",
    descriptionKey: "etf.quickView.indiaGrowth.description",
    labels: ["india"],
    sort: "etfReturn1Y",
    order: "desc",
  },
];

const LABEL_MAP = new Map(ALL_ETF_LABEL_NODES.map((l) => [l.id, l]));

/** @param {string} id */
export function getEtfLabelById(id) {
  return LABEL_MAP.get(id) || null;
}

/** @returns {EtfLabelDefinition[]} */
export function getAllEtfLabels() {
  return ALL_ETF_LABEL_NODES;
}

/** @returns {EtfLabelDefinition[]} */
export function getComputedEtfLabels() {
  return ETF_LABEL_DEFINITIONS;
}

/** @param {string[]} labelIds */
export function resolveEtfLabelIds(labelIds) {
  if (!Array.isArray(labelIds)) return [];
  return labelIds
    .map((id) => (typeof id === "string" ? id.trim() : ""))
    .filter(Boolean)
    .filter((id) => LABEL_MAP.has(id));
}

/** @param {string[]} labelIds */
export function resolveLabelsToColumns(labelIds) {
  const cols = new Set();
  for (const id of resolveEtfLabelIds(labelIds)) {
    const def = LABEL_MAP.get(id);
    if (def?.columns) {
      for (const c of def.columns) cols.add(c);
    }
  }
  return [...cols];
}

/** @param {string[]} labelIds */
export function resolveLabelDisplayNames(labelIds) {
  return resolveEtfLabelIds(labelIds).map((id) => LABEL_MAP.get(id)?.displayName || id);
}
