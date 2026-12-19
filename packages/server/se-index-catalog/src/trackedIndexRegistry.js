/**
 * Tracked index universe for syncIndexes and the Indexes UI.
 *
 * Conventions:
 * - `symbol` — EODHD end-of-day API symbol (e.g. `*.INDX`, `*.TA`, `*.JSE`). Feed key; not the same as every venue’s on-screen ticker.
 * - `indexCode` — Short label in the app (often press-style: SPX, DAX, TA35). May differ from futures mnemonics (e.g. Euronext PX1 for CAC 40).
 * - `indexName` — Human-readable index name; we note price vs total return in `providerNotes` where it matters.
 * - `yahooSymbol` — Yahoo Finance quote symbol (often `^` prefix for major indices).
 * - `providerNotes` — Vendor aliases, price vs TR, or alternate EODHD symbols if the primary feed is empty.
 * - `historyFallback` — Optional secondary history source when EODHD returns no bars. **`yahoo` is ZA-only** (see `indexHistoryFallbackPolicy.js`).
 */
import { assertYahooFallbackMarket } from "./indexHistoryFallbackPolicy.js";

function createIndex(
  symbol,
  indexCode,
  indexName,
  currency,
  yahooSymbol,
  providerNotes = null,
  options = {}
) {
  return {
    symbol,
    indexCode,
    indexName,
    currency,
    yahooSymbol,
    ...(providerNotes ? { providerNotes } : {}),
    ...(options.historyFallback ? { historyFallback: options.historyFallback } : {}),
  };
}

function createMarket(config) {
  return config;
}

export const TRACKED_INDEX_MARKETS = [
  createMarket({
    marketCode: "US",
    marketName: "United States",
    regionCode: "AMER",
    regionName: "Americas",
    countryCode: "US",
    countryName: "United States",
    exchangeCode: "INDX",
    exchangeName: "US Major Indexes",
    timezone: "America/New_York",
    workingHours: { open: 9, close: 16 },
    displayOrder: 1,
    indexes: [
      createIndex("GSPC.INDX", "SPX", "S&P 500", "USD", "^GSPC"),
      createIndex("DJI.INDX", "DJI", "Dow Jones Industrial Average", "USD", "^DJI"),
      createIndex("IXIC.INDX", "IXIC", "NASDAQ Composite", "USD", "^IXIC"),
      createIndex("RUT.INDX", "RUT", "Russell 2000", "USD", "^RUT"),
    ],
  }),
  createMarket({
    marketCode: "GB",
    marketName: "United Kingdom",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "GB",
    countryName: "United Kingdom",
    exchangeCode: "LSE",
    exchangeName: "London Stock Exchange",
    timezone: "Europe/London",
    workingHours: { open: 8, close: 16 },
    displayOrder: 2,
    indexes: [createIndex("UKX.INDX", "UKX", "FTSE 100", "GBP", "^FTSE")],
  }),
  createMarket({
    marketCode: "IE",
    marketName: "Ireland",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "IE",
    countryName: "Ireland",
    exchangeCode: "IR",
    exchangeName: "Euronext Dublin",
    timezone: "Europe/Dublin",
    workingHours: { open: 8, close: 16 },
    displayOrder: 3,
    indexes: [
      createIndex(
        "IETP.INDX",
        "ISEQ20",
        "ISEQ 20",
        "EUR",
        "^ISEQ",
        "EODHD symbol IETP.INDX is the ISEQ 20 price index; verify feed if empty."
      ),
    ],
  }),
  createMarket({
    marketCode: "FR",
    marketName: "France",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "FR",
    countryName: "France",
    exchangeCode: "PA",
    exchangeName: "Euronext Paris",
    timezone: "Europe/Paris",
    workingHours: { open: 9, close: 17 },
    displayOrder: 4,
    indexes: [
      createIndex(
        "FCHI.INDX",
        "CAC40",
        "CAC 40 (price)",
        "EUR",
        "^FCHI",
        "Euronext cash/price index; futures mnemonic often PX1. Not total return. Yahoo: ^FCHI."
      ),
      createIndex("CACLG.INDX", "CACLG", "CAC Large 60", "EUR", "^CACLG"),
      createIndex("CACMD.INDX", "CACMID60", "CAC Mid 60", "EUR", "^CM100"),
      createIndex(
        "CACT.INDX",
        "CACT",
        "CAC All-Tradable",
        "EUR",
        "^SBF250",
        "Yahoo lists this index as ^SBF250 (not ^CACT). EODHD: CACT.INDX."
      ),
    ],
  }),
  createMarket({
    marketCode: "NL",
    marketName: "Netherlands",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "NL",
    countryName: "Netherlands",
    exchangeCode: "AS",
    exchangeName: "Euronext Amsterdam",
    timezone: "Europe/Amsterdam",
    workingHours: { open: 9, close: 17 },
    displayOrder: 5,
    indexes: [
      createIndex("AEX.INDX", "AEX", "AEX", "EUR", "^AEX"),
      createIndex("AMX.INDX", "AMX", "AMX Midkap", "EUR", "^AMX"),
      createIndex("ASCX.INDX", "ASCX", "AScX", "EUR", "^ASCX"),
    ],
  }),
  createMarket({
    marketCode: "DE",
    marketName: "Germany",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "DE",
    countryName: "Germany",
    exchangeCode: "XETRA",
    exchangeName: "XETRA",
    timezone: "Europe/Berlin",
    workingHours: { open: 9, close: 17 },
    displayOrder: 6,
    indexes: [
      createIndex(
        "GDAXI.INDX",
        "DAX",
        "DAX (total return)",
        "EUR",
        "^GDAXI",
        "Deutsche Börse DAX is a performance (total-return-style) benchmark; do not mix with price-only indices. Yahoo: ^GDAXI."
      ),
      createIndex("CDAXX.INDX", "CDAX", "CDAX", "EUR", "^CDAXX"),
      createIndex("MDAXI.INDX", "MDAX", "MDAX", "EUR", "^MDAXI"),
      createIndex("SDAXI.INDX", "SDAX", "SDAX", "EUR", "^SDAXI"),
      createIndex("TECDAX.INDX", "TECDAX", "TecDAX", "EUR", "^TECDAX"),
    ],
  }),
  createMarket({
    marketCode: "IT",
    marketName: "Italy",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "IT",
    countryName: "Italy",
    exchangeCode: "MI",
    exchangeName: "Borsa Italiana",
    timezone: "Europe/Rome",
    workingHours: { open: 9, close: 17 },
    displayOrder: 7,
    indexes: [
      createIndex(
        "FTSEMIB.INDX",
        "FTMIB",
        "FTSE MIB",
        "EUR",
        "FTSEMIB.MI",
        "If EOD returns no data, try feed symbol FTSEMIB.MI (same index, alternate suffix)."
      ),
    ],
  }),
  createMarket({
    marketCode: "CH",
    marketName: "Switzerland",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "CH",
    countryName: "Switzerland",
    exchangeCode: "SW",
    exchangeName: "SIX Swiss Exchange",
    timezone: "Europe/Zurich",
    workingHours: { open: 9, close: 17 },
    displayOrder: 8,
    indexes: [
      createIndex("SSMI.INDX", "SMI", "Swiss Market Index", "CHF", "^SSMI"),
      createIndex("SSHI.INDX", "SPI", "Swiss Performance Index", "CHF", "^SSHI"),
      createIndex(
        "SLI.INDX",
        "SLI",
        "Swiss Leader Index",
        "CHF",
        "SLI.SW",
        "Yahoo quotes this index as SLI.SW (SIX), not ^SLI."
      ),
      createIndex("SMIM.INDX", "SMIM", "Swiss Mid Cap Index", "CHF", "^SMIM"),
    ],
  }),
  createMarket({
    marketCode: "DK",
    marketName: "Denmark",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "DK",
    countryName: "Denmark",
    exchangeCode: "CO",
    exchangeName: "Copenhagen Exchange",
    timezone: "Europe/Copenhagen",
    workingHours: { open: 9, close: 17 },
    displayOrder: 9,
    indexes: [
      createIndex("OMXC25.INDX", "OMXC25", "OMX Copenhagen 25", "DKK", "^OMXC25"),
      createIndex("OMXCPI.INDX", "OMXCPI", "OMX Copenhagen All Share PI", "DKK", "^OMXCPI"),
      createIndex("OMXCGI.INDX", "OMXCGI", "OMX Copenhagen All Share GI", "DKK", "^OMXCGI"),
    ],
  }),
  createMarket({
    marketCode: "NO",
    marketName: "Norway",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "NO",
    countryName: "Norway",
    exchangeCode: "OL",
    exchangeName: "Oslo Stock Exchange",
    timezone: "Europe/Oslo",
    workingHours: { open: 9, close: 16 },
    displayOrder: 10,
    indexes: [
      createIndex("OSEBX.INDX", "OSEBX", "Oslo Benchmark", "NOK", "^OSEBX"),
      createIndex(
        "OBX.OL",
        "OBX",
        "OBX (total return)",
        "NOK",
        "OBX.OL",
        "EODHD OBX.OL follows the total-return-style OBX series; Oslo also publishes a price-return OBX—levels can differ by a few percent vs TR."
      ),
    ],
  }),
  createMarket({
    marketCode: "BR",
    marketName: "Brazil",
    regionCode: "AMER",
    regionName: "Americas",
    countryCode: "BR",
    countryName: "Brazil",
    exchangeCode: "SA",
    exchangeName: "Sao Paulo Exchange",
    timezone: "America/Sao_Paulo",
    workingHours: { open: 10, close: 17 },
    displayOrder: 11,
    indexes: [
      createIndex("BVSP.INDX", "IBOV", "Ibovespa", "BRL", "^BVSP"),
      createIndex("IBX50.INDX", "IBX50", "IBrX 50", "BRL", "^IBX50"),
      createIndex("IBRA.SA", "IBRA", "Indice Brasil Amplo", "BRL", "^IBRA"),
      createIndex("MLCX.SA", "MLCX", "MidLarge Cap Index", "BRL", "^MLCX"),
    ],
  }),
  createMarket({
    marketCode: "CN",
    marketName: "China",
    regionCode: "APAC",
    regionName: "Asia-Pacific",
    countryCode: "CN",
    countryName: "China",
    exchangeCode: "SHG",
    exchangeName: "Shanghai and Shenzhen",
    timezone: "Asia/Shanghai",
    workingHours: { open: 9, close: 15 },
    displayOrder: 12,
    indexes: [
      createIndex("SSEC.INDX", "SSEC", "Shanghai Composite", "CNY", "000001.SS"),
      createIndex("399001.SHE", "SZCOMP", "Shenzhen Component", "CNY", "399001.SZ"),
      createIndex("CSI300.INDX", "CSI300", "CSI 300", "CNY", "000300.SS"),
      createIndex("CSI500.INDX", "CSI500", "CSI 500", "CNY", "000905.SS"),
    ],
  }),
  createMarket({
    marketCode: "JP",
    marketName: "Japan",
    regionCode: "APAC",
    regionName: "Asia-Pacific",
    countryCode: "JP",
    countryName: "Japan",
    exchangeCode: "TSE",
    exchangeName: "Tokyo Stock Exchange",
    timezone: "Asia/Tokyo",
    workingHours: { open: 9, close: 15 },
    displayOrder: 13,
    indexes: [
      createIndex(
        "N225.INDX",
        "N225",
        "Nikkei 225",
        "JPY",
        "^N225",
        "Nikkei 225 price index; some vendors use NI225. Yahoo: ^N225."
      ),
      createIndex("TOPX.INDX", "TOPIX", "TOPIX", "JPY", "^TOPX"),
      createIndex("JPXNK400.INDX", "JPX400", "JPX-Nikkei 400", "JPY", "^NKJP400"),
      createIndex("N300.INDX", "N300", "Nikkei 300", "JPY", "^N300"),
    ],
  }),
  createMarket({
    marketCode: "CA",
    marketName: "Canada",
    regionCode: "AMER",
    regionName: "Americas",
    countryCode: "CA",
    countryName: "Canada",
    exchangeCode: "TO",
    exchangeName: "Toronto Stock Exchange",
    timezone: "America/Toronto",
    workingHours: { open: 9, close: 16 },
    displayOrder: 14,
    indexes: [
      createIndex("GSPTSE.INDX", "GSPTSE", "S&P/TSX Composite", "CAD", "^GSPTSE"),
      createIndex("SPTSX60.INDX", "TSX60", "S&P/TSX 60", "CAD", "^TX60"),
      createIndex("SPCDNX.INDX", "CDNX", "S&P/TSX Venture Composite", "CAD", "^CDNX"),
    ],
  }),
  createMarket({
    marketCode: "AU",
    marketName: "Australia",
    regionCode: "APAC",
    regionName: "Asia-Pacific",
    countryCode: "AU",
    countryName: "Australia",
    exchangeCode: "AU",
    exchangeName: "Australian Securities Exchange",
    timezone: "Australia/Sydney",
    workingHours: { open: 10, close: 16 },
    displayOrder: 15,
    indexes: [
      createIndex("AXJO.INDX", "ASX200", "S&P/ASX 200", "AUD", "^AXJO"),
      createIndex("AORD.INDX", "AORD", "All Ordinaries", "AUD", "^AORD"),
      createIndex("ATOI.INDX", "ASX100", "S&P/ASX 100", "AUD", "^ATOI"),
      createIndex("AXAT.INDX", "AXAT", "S&P/ASX All Australian 200", "AUD", "^AXAT"),
    ],
  }),
  createMarket({
    marketCode: "ES",
    marketName: "Spain",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "ES",
    countryName: "Spain",
    exchangeCode: "MC",
    exchangeName: "Bolsa de Madrid",
    timezone: "Europe/Madrid",
    workingHours: { open: 9, close: 17 },
    displayOrder: 16,
    indexes: [
      createIndex("IBEX.INDX", "IBEX35", "IBEX 35", "EUR", "^IBEX"),
      createIndex("IBEXTR.INDX", "IBEXTR", "IBEX Total Return", "EUR", "^IBEXTR"),
    ],
  }),
  createMarket({
    marketCode: "SE",
    marketName: "Sweden",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "SE",
    countryName: "Sweden",
    exchangeCode: "ST",
    exchangeName: "Nasdaq Stockholm",
    timezone: "Europe/Stockholm",
    workingHours: { open: 9, close: 17 },
    displayOrder: 17,
    indexes: [
      createIndex("OMXS30.INDX", "OMXS30", "OMX Stockholm 30", "SEK", "^OMXS30"),
      createIndex("OMXSPI.INDX", "OMXSPI", "OMX Stockholm All Share", "SEK", "^OMXSPI"),
      createIndex("OMXSBGI.INDX", "OMXSBGI", "OMX Stockholm Benchmark GI", "SEK", "^OMXSBGI"),
      createIndex("OMXSMCPI.INDX", "OMXSMCPI", "OMX Stockholm Mid Cap", "SEK", "^OMXSMCPI"),
    ],
  }),
  createMarket({
    marketCode: "FI",
    marketName: "Finland",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "FI",
    countryName: "Finland",
    exchangeCode: "HE",
    exchangeName: "Nasdaq Helsinki",
    timezone: "Europe/Helsinki",
    workingHours: { open: 10, close: 18 },
    displayOrder: 18,
    indexes: [
      createIndex("OMXH25.INDX", "OMXH25", "OMX Helsinki 25", "EUR", "^OMXH25"),
      createIndex("OMXH.INDX", "OMXH", "OMX Helsinki All Share", "EUR", "^OMXH"),
      createIndex("OMXHPI.INDX", "OMXHPI", "OMX Helsinki Price Index", "EUR", "^OMXHPI"),
      createIndex("OMXHGI.INDX", "OMXHGI", "OMX Helsinki General", "EUR", "^OMXHGI"),
    ],
  }),
  createMarket({
    marketCode: "BE",
    marketName: "Belgium",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "BE",
    countryName: "Belgium",
    exchangeCode: "BR",
    exchangeName: "Euronext Brussels",
    timezone: "Europe/Brussels",
    workingHours: { open: 9, close: 17 },
    displayOrder: 19,
    indexes: [
      createIndex("BEL20.INDX", "BEL20", "BEL 20", "EUR", "^BFX"),
      createIndex("BELM.INDX", "BELMID", "BEL Mid", "EUR", "^BELM"),
      createIndex("BELS.INDX", "BELSMALL", "BEL Small", "EUR", "^BELS"),
      createIndex(
        "BSPT.INDX",
        "BELAS",
        "BEL All-Share Index",
        "EUR",
        "^BSPT",
        "Public name per Euronext (BEL All-Share). EODHD feed symbol BSPT.INDX."
      ),
    ],
  }),
  createMarket({
    marketCode: "AT",
    marketName: "Austria",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "AT",
    countryName: "Austria",
    exchangeCode: "VI",
    exchangeName: "Vienna Stock Exchange",
    timezone: "Europe/Vienna",
    workingHours: { open: 9, close: 17 },
    displayOrder: 20,
    indexes: [
      createIndex("ATX.INDX", "ATX", "Austrian Traded Index", "EUR", "^ATX"),
      createIndex("ATXPRIME.INDX", "ATXPRIME", "ATX Prime", "EUR", "^ATXPRIME"),
    ],
  }),
  createMarket({
    marketCode: "PT",
    marketName: "Portugal",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "PT",
    countryName: "Portugal",
    exchangeCode: "LS",
    exchangeName: "Euronext Lisbon",
    timezone: "Europe/Lisbon",
    workingHours: { open: 8, close: 16 },
    displayOrder: 21,
    indexes: [
      createIndex(
        "PSI20.INDX",
        "PSI",
        "PSI",
        "EUR",
        "^PSI20",
        "Euronext flagship national benchmark (rebranded from PSI 20, 2021–22). EODHD may still use PSI20.INDX as feed symbol."
      ),
      createIndex(
        "BVLG.INDX",
        "BVLG",
        "PSI All-Share Gross Return",
        "EUR",
        "^BVLG",
        "EODHD symbol BVLG.INDX; gross-return variant of the broad Portuguese market."
      ),
    ],
  }),
  createMarket({
    marketCode: "IL",
    marketName: "Israel",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "IL",
    countryName: "Israel",
    exchangeCode: "TA",
    exchangeName: "Tel Aviv Stock Exchange",
    timezone: "Asia/Jerusalem",
    workingHours: { open: 9, close: 17 },
    displayOrder: 22,
    indexes: [
      createIndex(
        "TA35.INDX",
        "TA35",
        "TA-35",
        "ILS",
        "^TA35.TA",
        "TASE blue-chip benchmark on EODHD index feed (TA35.INDX)."
      ),
    ],
  }),
  createMarket({
    marketCode: "ZA",
    marketName: "South Africa",
    regionCode: "EMEA",
    regionName: "Europe, Middle East & Africa",
    countryCode: "ZA",
    countryName: "South Africa",
    exchangeCode: "JSE",
    exchangeName: "Johannesburg Stock Exchange",
    timezone: "Africa/Johannesburg",
    workingHours: { open: 9, close: 17 },
    displayOrder: 23,
    indexes: [
      createIndex(
        "J200.JSE",
        "J200",
        "FTSE/JSE Top 40",
        "ZAR",
        "^J200.JO",
        "FTSE/JSE Top 40 (price). Yahoo often uses ^J200.JO; EODHD symbol may be J200.JSE. TR variants differ from price return.",
        { historyFallback: "yahoo" }
      ),
    ],
  }),
  createMarket({
    marketCode: "HK",
    marketName: "Hong Kong",
    regionCode: "APAC",
    regionName: "Asia-Pacific",
    countryCode: "HK",
    countryName: "Hong Kong",
    exchangeCode: "HK",
    exchangeName: "Hong Kong Exchange",
    timezone: "Asia/Hong_Kong",
    workingHours: { open: 9, close: 16 },
    displayOrder: 24,
    indexes: [
      createIndex("HSI.INDX", "HSI", "Hang Seng Index", "HKD", "^HSI"),
      createIndex("HSCI.INDX", "HSCI", "Hang Seng Composite", "HKD", "^HSCI"),
      createIndex("HSCE.INDX", "HSCEI", "Hang Seng China Enterprises", "HKD", "^HSCE"),
      createIndex("HSTECH.INDX", "HSTECH", "Hang Seng TECH", "HKD", "^HSTECH"),
    ],
  }),
  createMarket({
    marketCode: "SG",
    marketName: "Singapore",
    regionCode: "APAC",
    regionName: "Asia-Pacific",
    countryCode: "SG",
    countryName: "Singapore",
    exchangeCode: "SGX",
    exchangeName: "Singapore Exchange",
    timezone: "Asia/Singapore",
    workingHours: { open: 9, close: 17 },
    displayOrder: 25,
    indexes: [
      createIndex(
        "STI.INDX",
        "STI",
        "Straits Times Index",
        "SGD",
        "^STI",
        "If EOD returns no data, try alternate SGX index symbol from EODHD search (e.g. STI.SG)."
      ),
    ],
  }),
  createMarket({
    marketCode: "IN",
    marketName: "India",
    regionCode: "APAC",
    regionName: "Asia-Pacific",
    countryCode: "IN",
    countryName: "India",
    exchangeCode: "NSE",
    exchangeName: "National Stock Exchange of India",
    timezone: "Asia/Kolkata",
    workingHours: { open: 9, close: 15 },
    displayOrder: 26,
    indexes: [
      createIndex("NSEI.INDX", "NIFTY50", "NIFTY 50", "INR", "^NSEI"),
      createIndex("BSESN.INDX", "SENSEX", "BSE Sensex", "INR", "^BSESN"),
      createIndex("CNX100.INDX", "NIFTY100", "NIFTY 100", "INR", "^CNX100"),
      createIndex("CRSLDX.INDX", "NIFTY500", "NIFTY 500", "INR", "^CRSLDX"),
    ],
  }),
  createMarket({
    marketCode: "KR",
    marketName: "South Korea",
    regionCode: "APAC",
    regionName: "Asia-Pacific",
    countryCode: "KR",
    countryName: "South Korea",
    exchangeCode: "KO",
    exchangeName: "Korea Exchange",
    timezone: "Asia/Seoul",
    workingHours: { open: 9, close: 15 },
    displayOrder: 27,
    indexes: [
      createIndex("KS11.INDX", "KOSPI", "KOSPI Composite", "KRW", "^KS11"),
      createIndex("KQ11.INDX", "KOSDAQ", "KOSDAQ Composite", "KRW", "^KQ11"),
      createIndex("KOSPI200.INDX", "KOSPI200", "KOSPI 200", "KRW", "^KOSPI200"),
    ],
  }),
  createMarket({
    marketCode: "TW",
    marketName: "Taiwan",
    regionCode: "APAC",
    regionName: "Asia-Pacific",
    countryCode: "TW",
    countryName: "Taiwan",
    exchangeCode: "TWSE",
    exchangeName: "Taiwan Stock Exchange",
    timezone: "Asia/Taipei",
    workingHours: { open: 9, close: 13 },
    displayOrder: 28,
    indexes: [
      createIndex("TWII.INDX", "TWII", "Taiwan Capitalization Weighted Index", "TWD", "^TWII"),
    ],
  }),
  createMarket({
    marketCode: "MX",
    marketName: "Mexico",
    regionCode: "AMER",
    regionName: "Americas",
    countryCode: "MX",
    countryName: "Mexico",
    exchangeCode: "MX",
    exchangeName: "Mexican Exchange",
    timezone: "America/Mexico_City",
    workingHours: { open: 8, close: 15 },
    displayOrder: 29,
    indexes: [
      createIndex(
        "MXX.INDX",
        "MXX",
        "S&P/BMV IPC",
        "MXN",
        "^MXX",
        "Mexico’s headline equity benchmark; Yahoo chart symbol ^MXX. EODHD: MXX.INDX."
      ),
    ],
  }),
];

export function flattenTrackedIndexes(markets = TRACKED_INDEX_MARKETS) {
  return markets.flatMap((market) =>
    market.indexes.map((index, indexOffset) => {
      assertYahooFallbackMarket(index, market.marketCode);
      return {
        ...index,
        marketCode: market.marketCode,
        marketName: market.marketName,
        regionCode: market.regionCode,
        regionName: market.regionName,
        countryCode: market.countryCode,
        countryName: market.countryName,
        exchangeCode: market.exchangeCode,
        exchangeName: market.exchangeName,
        timezone: market.timezone,
        workingHours: market.workingHours,
        marketDisplayOrder: market.displayOrder,
        displayOrder: indexOffset + 1,
      };
    })
  );
}

export function countTrackedMarkets(markets = TRACKED_INDEX_MARKETS) {
  return markets.length;
}

export function countTrackedIndexes(markets = TRACKED_INDEX_MARKETS) {
  return flattenTrackedIndexes(markets).length;
}

/** Global benchmark: the first US catalog index (S&P 500). */
export function globalBenchmarkIndex(markets = TRACKED_INDEX_MARKETS) {
  const market = markets.find((row) => row.marketCode === "US");
  const index = market?.indexes?.[0];
  if (!index?.symbol) return null;
  return { symbol: index.symbol, marketCode: market.marketCode };
}

export function groupTrackedIndexesByMarket(markets = TRACKED_INDEX_MARKETS) {
  return flattenTrackedIndexes(markets).reduce((acc, trackedIndex) => {
    if (!acc[trackedIndex.marketCode]) {
      acc[trackedIndex.marketCode] = [];
    }
    acc[trackedIndex.marketCode].push(trackedIndex);
    return acc;
  }, {});
}
