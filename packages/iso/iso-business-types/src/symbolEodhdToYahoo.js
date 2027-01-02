/**
 * Maps EODHD (database) symbol format to Yahoo Finance quote symbols.
 *
 * EODHD uses full exchange codes (e.g. ACE.NSE, FTB.JSE); Yahoo uses different suffixes
 * (e.g. ACE.NS, FTB.JO). Unmapped exchanges return the input unchanged.
 *
 * @see https://help.yahoo.com/kb/SLN2310.html (Yahoo exchange suffixes)
 */

const EODHD_TO_YAHOO_EXCHANGE = {
  // India
  NSE: 'NS',
  BSE: 'BO',

  // UK
  LSE: 'L',

  // US — Yahoo uses bare ticker
  US: '',

  TO: 'TO',
  // Cboe Canada (formerly NEO Exchange): Yahoo suffix .NE
  NEO: 'NE',
  OL: 'OL',
  V: 'V',
  AX: 'AX',
  SA: 'SA',
  VI: 'VI',
  BR: 'BR',

  // Johannesburg (EODHD: .JSE, Yahoo: .JO)
  JSE: 'JO',
};

/**
 * @param {string | null | undefined} eodhdSymbol
 * @returns {string}
 */
export function symbolToYahoo(eodhdSymbol) {
  if (!eodhdSymbol || typeof eodhdSymbol !== 'string') {
    return eodhdSymbol ?? '';
  }

  const trimmed = eodhdSymbol.trim();
  const dotIndex = trimmed.lastIndexOf('.');

  if (dotIndex === -1) {
    return trimmed;
  }

  const ticker = trimmed.slice(0, dotIndex);
  const eodhdExchange = trimmed.slice(dotIndex + 1).toUpperCase();
  const yahooSuffix = EODHD_TO_YAHOO_EXCHANGE[eodhdExchange];

  if (yahooSuffix === undefined) {
    return trimmed;
  }

  if (yahooSuffix === '') {
    return ticker;
  }

  return `${ticker}.${yahooSuffix}`;
}
