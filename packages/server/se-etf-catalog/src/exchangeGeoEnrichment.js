/** @type {Record<string, string>} */
const ISO2_TO_CONTINENT = {
  AD: "Europe",
  AE: "Asia",
  AR: "South America",
  AT: "Europe",
  AU: "Oceania",
  BE: "Europe",
  BG: "Europe",
  BH: "Asia",
  BM: "North America",
  BR: "South America",
  CA: "North America",
  CH: "Europe",
  CL: "South America",
  CN: "Asia",
  CO: "South America",
  CY: "Europe",
  CZ: "Europe",
  DE: "Europe",
  DK: "Europe",
  EE: "Europe",
  EG: "Africa",
  ES: "Europe",
  FI: "Europe",
  FR: "Europe",
  GB: "Europe",
  GR: "Europe",
  HK: "Asia",
  HR: "Europe",
  HU: "Europe",
  ID: "Asia",
  IE: "Europe",
  IL: "Asia",
  IN: "Asia",
  IS: "Europe",
  IT: "Europe",
  JP: "Asia",
  KR: "Asia",
  KW: "Asia",
  LI: "Europe",
  LT: "Europe",
  LU: "Europe",
  LV: "Europe",
  MC: "Europe",
  MT: "Europe",
  MX: "North America",
  MY: "Asia",
  NL: "Europe",
  NO: "Europe",
  NZ: "Oceania",
  PE: "South America",
  PH: "Asia",
  PL: "Europe",
  PT: "Europe",
  QA: "Asia",
  RO: "Europe",
  RU: "Europe",
  SA: "Asia",
  SE: "Europe",
  SG: "Asia",
  SI: "Europe",
  SK: "Europe",
  TH: "Asia",
  TR: "Asia",
  TW: "Asia",
  US: "North America",
  VE: "South America",
  VN: "Asia",
  ZA: "Africa",
};

/** @type {Record<string, string>} */
const EXCHANGE_MIC_TO_CITY = {
  NYSE: "New York",
  NASDAQ: "New York",
  NYSEARCA: "New York",
  NYSEMKT: "New York",
  BATS: "New York",
  ARCA: "New York",
  AMEX: "New York",
  LSE: "London",
  LSEIOB: "London",
  XETRA: "Frankfurt",
  F: "Frankfurt",
  PA: "Paris",
  SW: "Zurich",
  AS: "Amsterdam",
  BR: "Brussels",
  MI: "Milan",
  MC: "Madrid",
  ST: "Stockholm",
  HE: "Helsinki",
  CO: "Copenhagen",
  OL: "Oslo",
  IR: "Dublin",
  V: "Toronto",
  TO: "Toronto",
  NEO: "Toronto",
  AU: "Sydney",
  HK: "Hong Kong",
  SG: "Singapore",
  T: "Tokyo",
  KO: "Seoul",
  TW: "Taipei",
  BO: "Mumbai",
  NS: "Mumbai",
};

/** @type {Record<string, string>} */
const EXCHANGE_NAME_TO_CITY = {
  "London Stock Exchange": "London",
  "Frankfurt Stock Exchange": "Frankfurt",
  "Euronext Paris": "Paris",
  "SIX Swiss Exchange": "Zurich",
  "Tokyo Stock Exchange": "Tokyo",
  "Hong Kong Stock Exchange": "Hong Kong",
  "Australian Securities Exchange": "Sydney",
  "Toronto Stock Exchange": "Toronto",
};

/**
 * @param {string | null | undefined} iso2
 * @returns {string | null}
 */
export function continentFromCountryIso2(iso2) {
  const code = String(iso2 || "")
    .trim()
    .toUpperCase();
  if (!code) return null;
  return ISO2_TO_CONTINENT[code] ?? null;
}

/**
 * @param {string | null | undefined} exchangeMic
 * @param {string | null | undefined} exchangeName
 * @returns {string | null}
 */
export function deriveExchangeCity(exchangeMic, exchangeName) {
  const mic = String(exchangeMic || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  if (mic && EXCHANGE_MIC_TO_CITY[mic]) {
    return EXCHANGE_MIC_TO_CITY[mic];
  }

  const name = String(exchangeName || "").trim();
  if (!name) return null;

  for (const [needle, city] of Object.entries(EXCHANGE_NAME_TO_CITY)) {
    if (name.includes(needle)) return city;
  }

  return null;
}

/**
 * @param {object | null | undefined} exchangeDoc from exchanges collection
 * @param {{ exchangeMic?: string | null }} [opts]
 */
export function buildExchangeGeoFields(exchangeDoc, { exchangeMic } = {}) {
  if (!exchangeDoc) {
    return {
      exchangeCountry: null,
      exchangeCountryIso2: null,
      exchangeCountryIso3: null,
      exchangeContinent: null,
      exchangeCity: deriveExchangeCity(exchangeMic, null),
    };
  }

  const iso2 = exchangeDoc.CountryISO2 ?? null;
  return {
    exchangeCountry: exchangeDoc.Country ?? null,
    exchangeCountryIso2: iso2,
    exchangeCountryIso3: exchangeDoc.CountryISO3 ?? null,
    exchangeContinent: continentFromCountryIso2(iso2),
    exchangeCity: deriveExchangeCity(exchangeMic, exchangeDoc.Name ?? exchangeDoc.name),
  };
}
