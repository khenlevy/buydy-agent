import {
  ALLOC_COLS,
  BOND_COLS,
  CAP_COLS,
  GEO_COLS,
  ISSUER_COLS,
  SECTOR_COLS,
  STYLE_COLS,
  computedLabelFilter,
  countryLabel,
  defineLabel,
  indexLabel,
  themeLabel,
} from "./etfLabelBuilders.js";

/** @type {import('./etfLabelBuilders.js').EtfLabelDefinition[]} */
export const ETF_CATALOG_LABELS = [
  // --- More geography (countries & regions) ---
  ...[
    ["canada", "Canada", ["Canada", "Canadian"], { featured: true, popularity: 85 }],
    ["australia", "Australia", ["Australia", "Australasia"], { featured: true, popularity: 70 }],
    ["south-korea", "South Korea", ["Korea", "South Korea"], { popularity: 65 }],
    ["taiwan", "Taiwan", ["Taiwan"], { popularity: 60 }],
    ["hong-kong", "Hong Kong", ["Hong Kong"], { popularity: 58 }],
    ["singapore", "Singapore", ["Singapore"], { popularity: 55 }],
    ["brazil", "Brazil", ["Brazil"], { featured: true, popularity: 72 }],
    ["mexico", "Mexico", ["Mexico"], { popularity: 62 }],
    ["argentina", "Argentina", ["Argentina"], { popularity: 40 }],
    ["chile", "Chile", ["Chile"], { popularity: 38 }],
    ["colombia", "Colombia", ["Colombia"], { popularity: 36 }],
    ["germany", "Germany", ["Germany", "German"], { featured: true, popularity: 75 }],
    ["france", "France", ["France", "French"], { popularity: 68 }],
    ["italy", "Italy", ["Italy", "Italian"], { popularity: 55 }],
    ["spain", "Spain", ["Spain", "Spanish"], { popularity: 52 }],
    ["netherlands", "Netherlands", ["Netherlands", "Dutch"], { popularity: 48 }],
    ["switzerland", "Switzerland", ["Switzerland", "Swiss"], { popularity: 65 }],
    ["sweden", "Sweden", ["Sweden", "Swedish"], { popularity: 45 }],
    ["norway", "Norway", ["Norway", "Norwegian"], { popularity: 42 }],
    ["denmark", "Denmark", ["Denmark", "Danish"], { popularity: 40 }],
    ["finland", "Finland", ["Finland", "Finnish"], { popularity: 38 }],
    ["poland", "Poland", ["Poland", "Polish"], { popularity: 44 }],
    ["turkey", "Turkey", ["Turkey", "Turkish"], { popularity: 42 }],
    ["south-africa", "South Africa", ["South Africa"], { popularity: 50 }],
    ["israel", "Israel", ["Israel"], { popularity: 48 }],
    ["saudi-arabia", "Saudi Arabia", ["Saudi", "Arabia"], { popularity: 55 }],
    ["uae", "UAE", ["UAE", "Emirates"], { popularity: 48 }],
    ["indonesia", "Indonesia", ["Indonesia"], { popularity: 52 }],
    ["malaysia", "Malaysia", ["Malaysia"], { popularity: 45 }],
    ["thailand", "Thailand", ["Thailand"], { popularity: 44 }],
    ["vietnam", "Vietnam", ["Vietnam"], { popularity: 50 }],
    ["philippines", "Philippines", ["Philippines"], { popularity: 42 }],
    ["new-zealand", "New Zealand", ["New Zealand"], { popularity: 40 }],
    ["ireland", "Ireland", ["Ireland", "Irish"], { popularity: 48 }],
    ["belgium", "Belgium", ["Belgium"], { popularity: 35 }],
    ["austria", "Austria", ["Austria"], { popularity: 35 }],
    ["portugal", "Portugal", ["Portugal"], { popularity: 34 }],
    ["greece", "Greece", ["Greece", "Greek"], { popularity: 32 }],
    ["egypt", "Egypt", ["Egypt"], { popularity: 30 }],
    ["nigeria", "Nigeria", ["Nigeria"], { popularity: 28 }],
    ["kenya", "Kenya", ["Kenya"], { popularity: 25 }],
    ["peru", "Peru", ["Peru"], { popularity: 28 }],
    ["pakistan", "Pakistan", ["Pakistan"], { popularity: 26 }],
  ].map(([id, name, needles, extra]) => countryLabel(id, name, needles, extra)),

  defineLabel("africa", "Africa", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Africa" },
      { field: "etfIndexName", op: "contains", value: "Africa" },
      { field: "etfAfricaMiddleEastWeight", op: "gte", value: 40 },
    ],
    columns: GEO_COLS,
    searchTerms: ["Africa", "MENA", "Sub-Saharan"],
    popularity: 45,
    filters: computedLabelFilter("africa"),
  }),
  defineLabel("middle-east", "Middle East", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Middle East" },
      { field: "etfIndexName", op: "contains", value: "Middle East" },
      { field: "etfAfricaMiddleEastWeight", op: "gte", value: 35 },
    ],
    columns: GEO_COLS,
    searchTerms: ["MENA", "Gulf", "GCC"],
    popularity: 42,
    filters: computedLabelFilter("middle-east"),
  }),
  defineLabel("asean", "ASEAN / Southeast Asia", "geography", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "ASEAN" },
      { field: "etfIndexName", op: "contains", value: "Southeast Asia" },
      { field: "etfAsiaEmergingWeight", op: "gte", value: 45 },
    ],
    columns: GEO_COLS,
    searchTerms: ["ASEAN", "Southeast Asia", "Asia ex-Japan"],
    popularity: 48,
    filters: computedLabelFilter("asean"),
  }),
  defineLabel("nordics", "Nordics", "geography", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Nordic" },
      { field: "etfIndexName", op: "contains", value: "Scandinav" },
    ],
    columns: GEO_COLS,
    searchTerms: ["Sweden", "Norway", "Denmark", "Finland", "Nordic"],
    popularity: 40,
    filters: computedLabelFilter("nordics"),
  }),
  defineLabel("frontier-markets", "Frontier markets", "geography", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Frontier" },
      { field: "etfIndexName", op: "contains", value: "Frontier" },
    ],
    columns: GEO_COLS,
    popularity: 35,
    filters: computedLabelFilter("frontier-markets"),
  }),
  defineLabel("developed-ex-us", "Developed ex-US", "geography", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Developed ex" },
      { field: "etfIndexName", op: "contains", value: "EAFE" },
      { field: "etfIndexName", op: "contains", value: "ex-US" },
    ],
    columns: GEO_COLS,
    searchTerms: ["EAFE", "Developed Markets ex-US", "International developed"],
    featured: true,
    popularity: 68,
    filters: computedLabelFilter("developed-ex-us"),
  }),

  // --- Index / benchmark labels ---
  ...[
    ["sp-500", "S&P 500", ["S&P 500", "SP500"], { featured: true, popularity: 95 }],
    [
      "nasdaq-100",
      "Nasdaq-100",
      ["Nasdaq-100", "NASDAQ 100", "QQQ"],
      { featured: true, popularity: 90 },
    ],
    ["nasdaq-composite", "Nasdaq Composite", ["Nasdaq Composite"], { popularity: 55 }],
    ["dow-jones", "Dow Jones", ["Dow Jones", "DJIA"], { popularity: 70 }],
    ["russell-2000", "Russell 2000", ["Russell 2000", "RUT"], { featured: true, popularity: 78 }],
    ["russell-1000", "Russell 1000", ["Russell 1000"], { popularity: 60 }],
    ["russell-3000", "Russell 3000", ["Russell 3000"], { popularity: 45 }],
    ["msci-world", "MSCI World", ["MSCI World"], { popularity: 72 }],
    ["msci-acwi", "MSCI ACWI", ["MSCI ACWI", "All Country World"], { popularity: 65 }],
    ["msci-em", "MSCI Emerging Markets", ["MSCI Emerging"], { popularity: 68 }],
    ["msci-eafe", "MSCI EAFE", ["MSCI EAFE", "EAFE"], { popularity: 62 }],
    ["ftse-100", "FTSE 100", ["FTSE 100"], { popularity: 55 }],
    ["dax", "DAX", ["DAX"], { popularity: 50 }],
    ["nikkei", "Nikkei", ["Nikkei"], { popularity: 58 }],
    ["stoxx-600", "STOXX Europe 600", ["STOXX 600", "STOXX Europe"], { popularity: 52 }],
    [
      "crsp-total-market",
      "CRSP US Total Market",
      ["CRSP", "Total Market Index"],
      { popularity: 55 },
    ],
    [
      "total-stock-market",
      "US total stock market",
      ["Total Stock Market", "TSM"],
      { popularity: 75 },
    ],
    ["msci-usa", "MSCI USA", ["MSCI USA"], { popularity: 48 }],
    ["msci-india", "MSCI India", ["MSCI India"], { popularity: 50 }],
    ["msci-china", "MSCI China", ["MSCI China"], { popularity: 55 }],
  ].map(([id, name, needles, extra]) => indexLabel(id, name, needles, extra)),

  // --- Extended themes ---
  themeLabel(
    "cannabis",
    "Cannabis",
    [
      { field: "etfIndexName", op: "contains", value: "Cannabis" },
      { field: "etfDescription", op: "contains", value: "cannabis" },
    ],
    { searchTerms: ["Marijuana", "Pot"] }
  ),
  themeLabel("metaverse", "Metaverse", [
    { field: "etfIndexName", op: "contains", value: "Metaverse" },
  ]),
  themeLabel(
    "fintech",
    "FinTech",
    [
      { field: "etfIndexName", op: "contains", value: "FinTech" },
      { field: "etfIndexName", op: "contains", value: "Financial Technology" },
    ],
    { searchTerms: ["Financial technology", "Payments"] }
  ),
  themeLabel("blockchain", "Blockchain", [
    { field: "etfIndexName", op: "contains", value: "Blockchain" },
    { field: "name", op: "contains", value: "Blockchain" },
    { field: "name", op: "blockchainTheme", value: true },
  ]),
  themeLabel(
    "bitcoin",
    "Bitcoin",
    [
      { field: "etfIndexName", op: "contains", value: "Bitcoin" },
      { field: "etfIndexName", op: "contains", value: "BTC" },
      { field: "name", op: "contains", value: "Bitcoin" },
      { field: "name", op: "contains", value: "BTC" },
      { field: "name", op: "bitcoinTheme", value: true },
    ],
    { featured: true, popularity: 80, searchTerms: ["BTC", "Crypto"] }
  ),
  themeLabel(
    "ethereum",
    "Ethereum",
    [
      { field: "etfIndexName", op: "contains", value: "Ethereum" },
      { field: "name", op: "contains", value: "Ethereum" },
      { field: "name", op: "ethereumTheme", value: true },
    ],
    { searchTerms: ["ETH"] }
  ),
  themeLabel(
    "uranium",
    "Uranium / Nuclear",
    [
      { field: "etfIndexName", op: "contains", value: "Uranium" },
      { field: "etfIndexName", op: "contains", value: "Nuclear" },
    ],
    { searchTerms: ["Nuclear energy"] }
  ),
  themeLabel(
    "lithium",
    "Lithium & battery",
    [
      { field: "etfIndexName", op: "contains", value: "Lithium" },
      { field: "etfIndexName", op: "contains", value: "Battery" },
    ],
    { searchTerms: ["EV battery", "Energy storage"] }
  ),
  themeLabel("solar", "Solar energy", [{ field: "etfIndexName", op: "contains", value: "Solar" }], {
    searchTerms: ["Clean energy", "Renewable"],
  }),
  themeLabel("wind", "Wind energy", [{ field: "etfIndexName", op: "contains", value: "Wind" }]),
  themeLabel("hydrogen", "Hydrogen", [
    { field: "etfIndexName", op: "contains", value: "Hydrogen" },
  ]),
  themeLabel(
    "oil-gas",
    "Oil & gas",
    [
      { field: "etfIndexName", op: "contains", value: "Oil" },
      { field: "etfIndexName", op: "contains", value: "Gas" },
      { field: "etfCategory", op: "contains", value: "Energy" },
    ],
    { featured: true, popularity: 65, searchTerms: ["Energy", "Crude"] }
  ),
  themeLabel("copper", "Copper / metals", [
    { field: "etfIndexName", op: "contains", value: "Copper" },
    { field: "etfIndexName", op: "contains", value: "Metals" },
  ]),
  defineLabel("rare-earth", "Rare earth", "theme", {
    matchRules: [{ field: "name", op: "rareEarthTheme", value: true }],
    columns: ["etfIndexName", "etfDescription", "etfCategory", "etfBasicMaterialsWeight"],
    searchTerms: ["Rare earth", "REE", "Lanthanide", "REMX", "EART", "Critical materials"],
    popularity: 52,
    filters: computedLabelFilter("rare-earth"),
  }),
  defineLabel("rare-metals", "Rare metals", "theme", {
    matchRules: [{ field: "name", op: "rareMetalsTheme", value: true }],
    columns: ["etfIndexName", "etfDescription", "etfCategory", "etfBasicMaterialsWeight"],
    searchTerms: [
      "Rare metals",
      "Strategic metals",
      "Critical minerals",
      "Critical materials",
      "REMX",
      "CRIT",
    ],
    popularity: 50,
    filters: computedLabelFilter("rare-metals"),
  }),
  themeLabel("silver", "Silver", [{ field: "etfIndexName", op: "contains", value: "Silver" }]),
  themeLabel(
    "agriculture",
    "Agriculture",
    [
      { field: "etfIndexName", op: "contains", value: "Agriculture" },
      { field: "etfIndexName", op: "contains", value: "Agribusiness" },
    ],
    { searchTerms: ["Farming", "Food"] }
  ),
  themeLabel("timber", "Timber & forestry", [
    { field: "etfIndexName", op: "contains", value: "Timber" },
    { field: "etfIndexName", op: "contains", value: "Forest" },
  ]),
  themeLabel(
    "reits",
    "REITs",
    [
      { field: "etfCategory", op: "contains", value: "Real Estate" },
      { field: "etfIndexName", op: "contains", value: "REIT" },
    ],
    { searchTerms: ["Real estate investment trust"] }
  ),
  themeLabel(
    "banks",
    "Banks",
    [
      { field: "etfIndexName", op: "contains", value: "Bank" },
      { field: "etfFinancialServicesWeight", op: "gte", value: 40 },
    ],
    { featured: true, popularity: 60 }
  ),
  themeLabel("insurance", "Insurance", [
    { field: "etfIndexName", op: "contains", value: "Insurance" },
  ]),
  themeLabel("pharma", "Pharmaceuticals", [
    { field: "etfIndexName", op: "contains", value: "Pharma" },
    { field: "etfIndexName", op: "contains", value: "Pharmaceutical" },
  ]),
  themeLabel("medical-devices", "Medical devices", [
    { field: "etfIndexName", op: "contains", value: "Medical Device" },
  ]),
  themeLabel("genomics", "Genomics", [
    { field: "etfIndexName", op: "contains", value: "Genomic" },
    { field: "etfIndexName", op: "contains", value: "Genome" },
  ]),
  themeLabel(
    "robotics",
    "Robotics & automation",
    [
      { field: "etfIndexName", op: "contains", value: "Robotic" },
      { field: "etfIndexName", op: "contains", value: "Automation" },
    ],
    { searchTerms: ["AI", "Industrial automation"] }
  ),
  themeLabel("5g", "5G & connectivity", [{ field: "etfIndexName", op: "contains", value: "5G" }], {
    searchTerms: ["Telecom", "Connectivity"],
  }),
  themeLabel("gaming", "Gaming & esports", [
    { field: "etfIndexName", op: "contains", value: "Gaming" },
    { field: "etfIndexName", op: "contains", value: "Esport" },
  ]),
  themeLabel("media", "Media & entertainment", [
    { field: "etfIndexName", op: "contains", value: "Media" },
    { field: "etfIndexName", op: "contains", value: "Entertainment" },
  ]),
  themeLabel("retail", "Retail", [{ field: "etfIndexName", op: "contains", value: "Retail" }]),
  themeLabel("transport", "Transport & logistics", [
    { field: "etfIndexName", op: "contains", value: "Transport" },
    { field: "etfIndexName", op: "contains", value: "Logistics" },
  ]),
  themeLabel("airlines", "Airlines", [{ field: "etfIndexName", op: "contains", value: "Airline" }]),
  themeLabel("hotels", "Hotels & lodging", [
    { field: "etfIndexName", op: "contains", value: "Hotel" },
    { field: "etfIndexName", op: "contains", value: "Lodging" },
  ]),
  themeLabel("restaurants", "Restaurants & food service", [
    { field: "etfIndexName", op: "contains", value: "Restaurant" },
  ]),
  themeLabel("luxury", "Luxury goods", [
    { field: "etfIndexName", op: "contains", value: "Luxury" },
  ]),
  themeLabel("homebuilders", "Homebuilders & housing", [
    { field: "etfIndexName", op: "contains", value: "Homebuilder" },
    { field: "etfIndexName", op: "contains", value: "Housing" },
  ]),
  themeLabel(
    "mlps",
    "MLPs / energy infrastructure",
    [
      { field: "etfIndexName", op: "contains", value: "MLP" },
      { field: "etfCategory", op: "contains", value: "Energy" },
    ],
    { searchTerms: ["Master limited partnership", "Pipeline"] }
  ),
  themeLabel(
    "covered-call",
    "Covered call / option income",
    [
      { field: "etfIndexName", op: "contains", value: "Covered Call" },
      { field: "etfCategory", op: "contains", value: "Derivative" },
    ],
    { searchTerms: ["Option income", "BuyWrite"] }
  ),
  themeLabel("buffer", "Buffer / defined outcome", [
    { field: "etfCategory", op: "eq", value: "Defined Outcome" },
    { field: "etfIndexName", op: "contains", value: "Buffer" },
    { field: "etfIndexName", op: "contains", value: "Defined Outcome" },
  ]),
  themeLabel("volatility", "Volatility / VIX", [
    { field: "etfIndexName", op: "contains", value: "VIX" },
    { field: "etfIndexName", op: "contains", value: "Volatility" },
  ]),
  themeLabel(
    "treasury",
    "Treasury / T-bills",
    [
      { field: "etfIndexName", op: "contains", value: "Treasury" },
      { field: "etfIndexName", op: "contains", value: "T-Bill" },
    ],
    { searchTerms: ["Government bonds", "TIPS"] }
  ),
  themeLabel(
    "municipal-bonds",
    "Municipal bonds",
    [
      { field: "etfCategory", op: "contains", value: "Muni" },
      { field: "etfIndexName", op: "contains", value: "Municipal" },
    ],
    { searchTerms: ["Muni", "Tax-free"] }
  ),
  themeLabel("short-term-bonds", "Short-term bonds", [
    { field: "etfCategory", op: "contains", value: "Short-Term Bond" },
    { field: "etfCategory", op: "contains", value: "Short Term Bond" },
    { field: "etfCategory", op: "eq", value: "Ultrashort Bond" },
  ]),
  themeLabel("long-term-bonds", "Long-term bonds", [
    { field: "etfCategory", op: "contains", value: "Long-Term Bond" },
    { field: "etfCategory", op: "contains", value: "Long Term Bond" },
    { field: "etfCategory", op: "contains", value: "Long Government" },
  ]),
  themeLabel(
    "preferred-securities",
    "Preferred securities",
    [
      { field: "etfCategory", op: "contains", value: "Preferred" },
      { field: "name", op: "contains", value: "Preferred" },
    ],
    { searchTerms: ["Preferred stock", "Hybrid income"] }
  ),
  themeLabel("floating-rate", "Floating rate", [
    { field: "etfIndexName", op: "contains", value: "Floating Rate" },
  ]),
  themeLabel("bank-loans", "Bank loans / senior loans", [
    { field: "etfCategory", op: "eq", value: "Bank Loan" },
    { field: "etfIndexName", op: "contains", value: "Bank Loan" },
    { field: "etfIndexName", op: "contains", value: "Senior Loan" },
  ]),
  defineLabel("clo", "CLO (collateralized loan obligations)", "bondSubtype", {
    matchRules: [{ field: "name", op: "cloTheme", value: true }],
    columns: BOND_COLS,
    searchTerms: ["CLO", "AAA CLO", "Collateralized loan obligation", "CLO ETF"],
    popularity: 48,
    filters: computedLabelFilter("clo"),
  }),
  themeLabel("convertible-bonds", "Convertible bonds", [
    { field: "etfIndexName", op: "contains", value: "Convertible" },
  ]),

  // --- Strategy / factor ---
  defineLabel("momentum", "Momentum", "strategy", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Momentum" },
      { field: "etfCategory", op: "contains", value: "Momentum" },
    ],
    columns: STYLE_COLS,
    searchTerms: ["Factor", "Trend"],
    popularity: 55,
    filters: computedLabelFilter("momentum"),
  }),
  defineLabel("quality", "Quality factor", "strategy", {
    matchRules: [{ field: "etfIndexName", op: "contains", value: "Quality" }],
    columns: STYLE_COLS,
    popularity: 52,
    filters: computedLabelFilter("quality"),
  }),
  defineLabel("low-volatility", "Low volatility", "strategy", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Low Volatility" },
      { field: "etfIndexName", op: "contains", value: "Minimum Volatility" },
    ],
    columns: STYLE_COLS,
    searchTerms: ["Min vol", "Defensive"],
    featured: true,
    popularity: 58,
    filters: computedLabelFilter("low-volatility"),
  }),
  defineLabel("smart-beta", "Smart beta / factor", "strategy", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Smart Beta" },
      { field: "etfIndexName", op: "contains", value: "Factor" },
    ],
    columns: STYLE_COLS,
    popularity: 48,
    filters: computedLabelFilter("smart-beta"),
  }),
  defineLabel("equal-weight", "Equal weight", "strategy", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Equal Weight" },
      { field: "etfIndexName", op: "contains", value: "Equal-Weight" },
    ],
    columns: STYLE_COLS,
    popularity: 45,
    filters: computedLabelFilter("equal-weight"),
  }),
  defineLabel("buyback", "Buyback / shareholder yield", "strategy", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Buyback" },
      { field: "etfIndexName", op: "contains", value: "Shareholder Yield" },
    ],
    columns: STYLE_COLS,
    popularity: 42,
    filters: computedLabelFilter("buyback"),
  }),
  defineLabel("aristocrats", "Dividend aristocrats", "strategy", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Aristocrat" },
      { field: "etfIndexName", op: "contains", value: "Dividend Growth" },
    ],
    columns: [...STYLE_COLS, "dividendYield"],
    searchTerms: ["Dividend growth", "Income"],
    popularity: 55,
    filters: computedLabelFilter("aristocrats"),
  }),
  defineLabel("inverse", "Inverse / bear", "strategy", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Inverse" },
      { field: "etfIndexName", op: "contains", value: "Short" },
      { field: "etfIndexName", op: "contains", value: "Inverse" },
      { field: "name", op: "contains", value: "Inverse" },
      { field: "name", op: "contains", value: "Bear" },
      { field: "etfDescription", op: "contains", value: "Inverse" },
    ],
    columns: STYLE_COLS,
    searchTerms: ["Bear", "Short"],
    popularity: 40,
    filters: computedLabelFilter("inverse"),
  }),

  // --- More issuers ---
  ...[
    ["vaneck", "VanEck", "VanEck"],
    ["proshares", "ProShares", "ProShares"],
    ["direxion", "Direxion", "Direxion"],
    ["ark", "ARK Invest", "ARK"],
    ["franklin", "Franklin Templeton", "Franklin"],
    ["jpmorgan", "JPMorgan", "JPMorgan"],
    ["blackrock", "BlackRock", "BlackRock"],
    ["pimco", "PIMCO", "PIMCO"],
    ["spdr-portfolio", "SPDR Portfolio", "SPDR Portfolio"],
    ["xtrackers", "Xtrackers / DWS", "Xtrackers"],
    ["aberdeen", "Aberdeen", "Aberdeen"],
    ["krane", "KraneShares", "Krane"],
    ["roundhill", "Roundhill", "Roundhill"],
    ["graniteshares", "GraniteShares", "GraniteShares"],
    ["amplify", "Amplify ETFs", "Amplify"],
    ["fidelity", "Fidelity", "Fidelity"],
    ["t-rowe-price", "T. Rowe Price", "T. Rowe"],
    ["goldman-sachs", "Goldman Sachs", "Goldman Sachs"],
  ].map(([id, name, needle]) =>
    defineLabel(id, name, "issuer", {
      matchRules: [{ field: "etfCompanyName", op: "contains", value: needle }],
      columns: ISSUER_COLS,
      searchTerms: [needle, name],
      filters: computedLabelFilter(id),
    })
  ),

  // --- More bond subtypes ---
  defineLabel("tips", "TIPS / inflation-linked", "bondSubtype", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Inflation" },
      { field: "etfIndexName", op: "contains", value: "TIPS" },
    ],
    columns: BOND_COLS,
    searchTerms: ["Inflation protected", "TIPS"],
    filters: computedLabelFilter("tips"),
  }),
  defineLabel("short-duration", "Short duration bonds", "bondSubtype", {
    matchRules: [
      {
        field: "etfCategory",
        op: "in",
        value: ["Ultrashort Bond", "Short-Term Bond", "Short Government"],
      },
    ],
    columns: BOND_COLS,
    filters: computedLabelFilter("short-duration"),
  }),
  defineLabel("intermediate-bonds", "Intermediate bonds", "bondSubtype", {
    matchRules: [{ field: "etfCategory", op: "contains", value: "Intermediate" }],
    columns: BOND_COLS,
    filters: computedLabelFilter("intermediate-bonds"),
  }),
  defineLabel("aggregate-bonds", "Aggregate / core bonds", "bondSubtype", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Core Bond" },
      { field: "etfIndexName", op: "contains", value: "Aggregate" },
    ],
    columns: BOND_COLS,
    searchTerms: ["Bloomberg Aggregate", "Core bond"],
    filters: computedLabelFilter("aggregate-bonds"),
  }),

  // --- Asset class extras ---
  defineLabel("alternatives", "Alternatives", "assetClass", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Alternative" },
      { field: "etfIndexName", op: "contains", value: "Alternative" },
    ],
    columns: ALLOC_COLS,
    filters: computedLabelFilter("alternatives"),
  }),
  defineLabel("cash-equivalents", "Cash / money market", "assetClass", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Money Market" },
      { field: "etfCashNetAssets", op: "gte", value: 80 },
    ],
    columns: ALLOC_COLS,
    searchTerms: ["Cash", "Ultra-short", "T-bill"],
    filters: computedLabelFilter("cash-equivalents"),
  }),

  // --- Sector niches ---
  defineLabel("biotech-sector", "Biotech sector", "sector", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Biotech" },
      { field: "etfHealthcareWeight", op: "gte", value: 50 },
    ],
    columns: SECTOR_COLS,
    filters: computedLabelFilter("biotech-sector"),
  }),
  defineLabel("software", "Software", "sector", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Software" },
      { field: "etfTechnologyWeight", op: "gte", value: 45 },
    ],
    columns: SECTOR_COLS,
    filters: computedLabelFilter("software"),
  }),
  defineLabel("hardware", "Hardware / equipment", "sector", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Hardware" },
      { field: "etfIndexName", op: "contains", value: "Semiconductor Equipment" },
    ],
    columns: SECTOR_COLS,
    filters: computedLabelFilter("hardware"),
  }),

  // --- Cap extras ---
  defineLabel("all-cap", "All cap", "capSize", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "All Cap" },
      { field: "etfIndexName", op: "contains", value: "Total Market" },
    ],
    columns: CAP_COLS,
    filters: computedLabelFilter("all-cap"),
  }),
  defineLabel("micro-cap", "Micro cap", "capSize", {
    matchRules: [
      { field: "etfMicroCapWeight", op: "gte", value: 25 },
      { field: "etfCategory", op: "contains", value: "Micro" },
    ],
    columns: CAP_COLS,
    filters: computedLabelFilter("micro-cap"),
  }),

  // --- Currency / hedging ---
  defineLabel("usd-hedged", "USD hedged", "strategy", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "USD Hedged" },
      { field: "etfIndexName", op: "contains", value: "Currency Hedged" },
    ],
    columns: STYLE_COLS,
    searchTerms: ["Currency hedge", "FX hedged"],
    filters: computedLabelFilter("usd-hedged"),
  }),
  defineLabel("unhedged", "Unhedged international", "strategy", {
    matchRules: [{ field: "etfIndexName", op: "contains", value: "Unhedged" }],
    columns: STYLE_COLS,
    filters: computedLabelFilter("unhedged"),
  }),

  // --- More themes & niches ---
  themeLabel("space", "Space & satellites", [
    { field: "etfIndexName", op: "contains", value: "Space" },
  ]),
  themeLabel("food-beverage", "Food & beverage", [
    { field: "etfIndexName", op: "contains", value: "Food" },
    { field: "etfIndexName", op: "contains", value: "Beverage" },
  ]),
  themeLabel("tobacco", "Tobacco", [{ field: "etfIndexName", op: "contains", value: "Tobacco" }]),
  themeLabel("chemicals", "Chemicals", [
    { field: "etfIndexName", op: "contains", value: "Chemical" },
  ]),
  themeLabel("construction", "Construction & engineering", [
    { field: "etfIndexName", op: "contains", value: "Construction" },
  ]),
  themeLabel("shipping", "Shipping & maritime", [
    { field: "etfIndexName", op: "contains", value: "Shipping" },
    { field: "etfIndexName", op: "contains", value: "Maritime" },
  ]),
  themeLabel("railroads", "Railroads", [
    { field: "etfIndexName", op: "contains", value: "Railroad" },
    { field: "etfIndexName", op: "contains", value: "Rail" },
  ]),
  themeLabel("steel", "Steel & iron", [{ field: "etfIndexName", op: "contains", value: "Steel" }]),
  themeLabel("paper", "Paper & packaging", [
    { field: "etfIndexName", op: "contains", value: "Paper" },
    { field: "etfIndexName", op: "contains", value: "Packaging" },
  ]),
  themeLabel("healthcare-providers", "Healthcare providers", [
    { field: "etfIndexName", op: "contains", value: "Health Care Providers" },
    { field: "etfIndexName", op: "contains", value: "Hospitals" },
  ]),
  themeLabel("telecom", "Telecom services", [
    { field: "etfIndexName", op: "contains", value: "Telecom" },
    { field: "etfCommunicationServicesWeight", op: "gte", value: 45 },
  ]),
  themeLabel("internet", "Internet & digital", [
    { field: "etfIndexName", op: "contains", value: "Internet" },
    { field: "etfIndexName", op: "contains", value: "Digital" },
  ]),
  themeLabel("ecommerce", "E-commerce", [
    { field: "etfIndexName", op: "contains", value: "E-Commerce" },
    { field: "etfIndexName", op: "contains", value: "Ecommerce" },
  ]),
  themeLabel("data-center", "Data centers & REIT", [
    { field: "etfIndexName", op: "contains", value: "Data Center" },
  ]),
  themeLabel("aging", "Aging / longevity", [
    { field: "etfIndexName", op: "contains", value: "Aging" },
    { field: "etfIndexName", op: "contains", value: "Longevity" },
  ]),
  themeLabel("cannabis-alt", "Alternative medicine", [
    { field: "etfIndexName", op: "contains", value: "Alternative Medicine" },
  ]),
  themeLabel("faith-based", "Faith-based / values", [
    { field: "etfIndexName", op: "contains", value: "Biblical" },
    { field: "etfIndexName", op: "contains", value: "Catholic" },
    { field: "etfIndexName", op: "contains", value: "Faith" },
  ]),
  themeLabel("vice-free", "Sin-free / vice-free", [
    { field: "etfIndexName", op: "contains", value: "Sin" },
    { field: "etfIndexName", op: "contains", value: "Vice" },
  ]),

  // --- More indices ---
  ...[
    ["s-p-midcap-400", "S&P MidCap 400", ["S&P MidCap 400", "MidCap 400"]],
    ["s-p-smallcap-600", "S&P SmallCap 600", ["S&P SmallCap 600", "SmallCap 600"]],
    ["msci-europe", "MSCI Europe", ["MSCI Europe"]],
    ["msci-pacific", "MSCI Pacific", ["MSCI Pacific"]],
    ["msci-em-asia", "MSCI EM Asia", ["MSCI EM Asia"]],
    ["msci-em-latam", "MSCI EM Latin America", ["MSCI EM Latin America"]],
    ["msci-em-europe", "MSCI EM Europe", ["MSCI EM Europe"]],
    ["msci-saudi", "MSCI Saudi Arabia", ["MSCI Saudi"]],
    ["msci-uae", "MSCI UAE", ["MSCI UAE"]],
    ["msci-taiwan", "MSCI Taiwan", ["MSCI Taiwan"]],
    ["msci-korea", "MSCI Korea", ["MSCI Korea"]],
    ["msci-singapore", "MSCI Singapore", ["MSCI Singapore"]],
    ["msci-australia", "MSCI Australia", ["MSCI Australia"]],
    ["msci-canada", "MSCI Canada", ["MSCI Canada"]],
    ["msci-brazil", "MSCI Brazil", ["MSCI Brazil"]],
    ["msci-indonesia", "MSCI Indonesia", ["MSCI Indonesia"]],
    ["msci-thailand", "MSCI Thailand", ["MSCI Thailand"]],
    ["msci-malaysia", "MSCI Malaysia", ["MSCI Malaysia"]],
    ["msci-philippines", "MSCI Philippines", ["MSCI Philippines"]],
    ["msci-vietnam", "MSCI Vietnam", ["MSCI Vietnam"]],
    ["msci-turkey", "MSCI Turkey", ["MSCI Turkey"]],
    ["msci-poland", "MSCI Poland", ["MSCI Poland"]],
    ["msci-south-africa", "MSCI South Africa", ["MSCI South Africa"]],
    ["msci-mexico", "MSCI Mexico", ["MSCI Mexico"]],
    ["msci-india-small", "MSCI India Small Cap", ["MSCI India Small"]],
    ["msci-china-a", "MSCI China A", ["MSCI China A"]],
    ["msci-china-tech", "MSCI China Tech", ["MSCI China Tech"]],
    [
      "bloomberg-aggregate",
      "Bloomberg US Aggregate",
      ["Bloomberg Aggregate", "Barclays Aggregate"],
    ],
    ["ice-bofa", "ICE BofA bond index", ["ICE BofA", "BofA Merrill"]],
    ["jpmorgan-em-bond", "JPMorgan EM bond index", ["JPMorgan EMBI", "EM Bond Index"]],
  ].map(([id, name, needles]) => indexLabel(id, name, needles)),

  // --- More countries (smaller markets) ---
  ...[
    ["czech-republic", "Czech Republic", ["Czech"]],
    ["hungary", "Hungary", ["Hungary", "Hungarian"]],
    ["romania", "Romania", ["Romania"]],
    ["ukraine", "Ukraine", ["Ukraine"]],
    ["kazakhstan", "Kazakhstan", ["Kazakhstan"]],
    ["qatar", "Qatar", ["Qatar"]],
    ["kuwait", "Kuwait", ["Kuwait"]],
    ["bahrain", "Bahrain", ["Bahrain"]],
    ["oman", "Oman", ["Oman"]],
    ["jordan", "Jordan", ["Jordan"]],
    ["lebanon", "Lebanon", ["Lebanon"]],
    ["morocco", "Morocco", ["Morocco"]],
    ["tunisia", "Tunisia", ["Tunisia"]],
    ["ghana", "Ghana", ["Ghana"]],
    ["ivory-coast", "Ivory Coast", ["Ivory Coast", "Côte d'Ivoire"]],
    ["bangladesh", "Bangladesh", ["Bangladesh"]],
    ["sri-lanka", "Sri Lanka", ["Sri Lanka"]],
    ["cambodia", "Cambodia", ["Cambodia"]],
    ["myanmar", "Myanmar", ["Myanmar"]],
    ["laos", "Laos", ["Laos"]],
    ["mongolia", "Mongolia", ["Mongolia"]],
    ["iceland", "Iceland", ["Iceland"]],
    ["luxembourg", "Luxembourg", ["Luxembourg"]],
    ["estonia", "Estonia", ["Estonia"]],
    ["latvia", "Latvia", ["Latvia"]],
    ["lithuania", "Lithuania", ["Lithuania"]],
    ["slovakia", "Slovakia", ["Slovakia"]],
    ["slovenia", "Slovenia", ["Slovenia"]],
    ["croatia", "Croatia", ["Croatia"]],
    ["serbia", "Serbia", ["Serbia"]],
    ["bulgaria", "Bulgaria", ["Bulgaria"]],
  ].map(([id, name, needles]) => countryLabel(id, name, needles)),

  // --- More strategy factors ---
  defineLabel("size-factor", "Size factor", "strategy", {
    matchRules: [{ field: "etfIndexName", op: "contains", value: "Size" }],
    columns: STYLE_COLS,
    filters: computedLabelFilter("size-factor"),
  }),
  defineLabel("profitability", "Profitability factor", "strategy", {
    matchRules: [{ field: "etfIndexName", op: "contains", value: "Profitability" }],
    columns: STYLE_COLS,
    filters: computedLabelFilter("profitability"),
  }),
  defineLabel("value-factor", "Value factor", "strategy", {
    matchRules: [{ field: "etfIndexName", op: "contains", value: "Value Factor" }],
    columns: STYLE_COLS,
    filters: computedLabelFilter("value-factor"),
  }),
  defineLabel("growth-factor", "Growth factor", "strategy", {
    matchRules: [{ field: "etfIndexName", op: "contains", value: "Growth Factor" }],
    columns: STYLE_COLS,
    filters: computedLabelFilter("growth-factor"),
  }),
  defineLabel("multifactor", "Multifactor", "strategy", {
    matchRules: [
      { field: "etfIndexName", op: "contains", value: "Multifactor" },
      { field: "etfIndexName", op: "contains", value: "Multi-Factor" },
    ],
    columns: STYLE_COLS,
    filters: computedLabelFilter("multifactor"),
  }),
  defineLabel("target-date", "Target-date / lifecycle", "strategy", {
    matchRules: [
      { field: "etfCategory", op: "contains", value: "Target Date" },
      { field: "etfIndexName", op: "contains", value: "Target Date" },
    ],
    columns: STYLE_COLS,
    searchTerms: ["Retirement", "Lifecycle", "Glide path"],
    filters: computedLabelFilter("target-date"),
  }),
  defineLabel("sector-rotation", "Sector rotation", "strategy", {
    matchRules: [{ field: "etfIndexName", op: "contains", value: "Sector Rotation" }],
    columns: STYLE_COLS,
    filters: computedLabelFilter("sector-rotation"),
  }),
  defineLabel("thematic-core", "Thematic core", "strategy", {
    matchRules: [{ field: "etfCategory", op: "contains", value: "Thematic" }],
    columns: STYLE_COLS,
    filters: computedLabelFilter("thematic-core"),
  }),
];

/** True only for the buyback label. Stock valuation does not qualify a fund. */
export function isBuybackEtf(label) {
  return (
    String(label || "")
      .trim()
      .toLowerCase() === "buyback"
  );
}
