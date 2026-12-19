/**
 * Holiday calendars outside the US, from 2026-12-24 on, in each exchange's local dates and times.
 * Extend every December, with the US calendar.
 *
 * Sources, read 2026-12-17:
 * - Europe and Johannesburg: Cboe Europe venue calendar (cboe.com/en/about/hours/european-equities),
 *   London times converted; Oslo, Milan and Dublin also match Euronext's 2027 calendar.
 * - AU asx.com.au, TO tsx.com, TSE jpx.co.jp, SA b3.com.br, NSE nseindia.com trading calendars.
 * - HK: HKEX circular CT/077/26. KO: year-end closing on 31 December, as KRX announces each year.
 * - TWSE twse.com.tw holiday schedule 2027 and MX bmv.com.mx holidays 2027. The exchange's own page
 *   for 25 December 2026 was already replaced by 2027; both markets keep that holiday every year.
 * - KO 2027: public holidays by law with their substitute days, listed the same by two calendars.
 *
 * Known gaps, also in INTERNATIONAL_HOLIDAYS_KNOWN_THROUGH_BY_EXCHANGE (no buys there past them):
 * SHG and SHE after 1 January 2027 (no calendar yet; Lunar New Year starts 5 February), NSE and SA
 * after January 2027, KO on 3 May and 19 July 2027 (the calendars disagree), and SGX after
 * 1 January 2027. SA on 31 December 2026 follows the same closing in 2025.
 */

/**
 * Last local date each calendar below is complete through. Past it the days read as trading days
 * only because nothing is listed, so a buy there is refused (`holidayCalendarCoverage`).
 */
export const INTERNATIONAL_HOLIDAYS_KNOWN_THROUGH = '2027-12-31';
export const INTERNATIONAL_HOLIDAYS_KNOWN_THROUGH_BY_EXCHANGE = Object.freeze({
  SHG: '2027-01-01',
  SHE: '2027-01-01',
  SGX: '2027-01-01',
  // Republic Day, 26 January 2027, is not listed yet.
  NSE: '2027-01-25',
  // B3: Carnival 2027 is not listed yet.
  SA: '2027-01-31',
  // 3 May 2027: the calendars disagree.
  KO: '2027-05-02',
});

const closed = (name) => Object.freeze({ type: 'official', name });
const early = (name, hour, minute = 0) =>
  Object.freeze({ type: 'earlyClose', name, close: { hour, minute } });

const NEW_YEAR_2027 = { '2027-01-01': closed("New Year's Day") };
const CHRISTMAS_2026 = {
  '2026-12-25': closed('Christmas Day'),
  ...NEW_YEAR_2027,
};

/** Closed on every European venue below. 25 and 26 December 2027 fall on a weekend. */
const EUROPE = {
  ...CHRISTMAS_2026,
  '2027-03-26': closed('Good Friday'),
  '2027-03-29': closed('Easter Monday'),
};

/** Both eves in both years: a full closing, or an early one at `hour:minute`. */
function eves(entry) {
  const christmas = entry('Christmas Eve');
  const newYear = entry("New Year's Eve");
  return {
    '2026-12-24': christmas,
    '2026-12-31': newYear,
    '2027-12-24': christmas,
    '2027-12-31': newYear,
  };
}

const eveClosed = eves(closed);
const eveEarly = (hour, minute) => eves((name) => early(name, hour, minute));

const EURONEXT = { ...EUROPE, ...eveEarly(13, 55) };

const CHINA = { ...NEW_YEAR_2027 };

export const INTERNATIONAL_EXCHANGE_HOLIDAYS = Object.freeze({
  PA: EURONEXT,
  AS: EURONEXT,
  BR: EURONEXT,
  MC: EURONEXT,
  LS: { ...EUROPE, ...eveEarly(12, 55) },
  MI: {
    ...EURONEXT,
    '2026-12-24': closed('Christmas Eve'),
    '2026-12-31': closed("New Year's Eve"),
  },
  IR: {
    ...EUROPE,
    ...eveEarly(12, 28),
    '2026-12-28': closed('Christmas Holiday (observed)'),
    '2027-05-03': closed('May Bank Holiday'),
    '2027-12-27': closed('Christmas Day (observed)'),
    '2027-12-28': closed('Christmas Holiday (observed)'),
  },
  LSE: {
    ...EUROPE,
    ...eveEarly(12, 30),
    '2026-12-28': closed('Boxing Day (observed)'),
    '2027-05-03': closed('Early May Bank Holiday'),
    '2027-05-31': closed('Spring Bank Holiday'),
    '2027-08-30': closed('Summer Bank Holiday'),
    '2027-12-27': closed('Christmas Day (observed)'),
    '2027-12-28': closed('Boxing Day (observed)'),
  },
  XETRA: {
    ...EUROPE,
    ...eveClosed,
    '2026-12-30': early('Final trading session', 14),
    '2027-12-30': early('Final trading session', 14),
  },
  VI: {
    ...EUROPE,
    ...eveClosed,
    '2026-12-30': early('Final trading session', 14, 15),
    '2027-10-26': closed('National Holiday'),
    '2027-12-30': early('Final trading session', 14, 15),
  },
  SW: {
    ...EUROPE,
    ...eveClosed,
    '2027-05-06': closed('Ascension Day'),
    '2027-05-17': closed('Whit Monday'),
  },
  CO: {
    ...EUROPE,
    ...eveClosed,
    '2027-03-25': closed('Maundy Thursday'),
    '2027-05-06': closed('Ascension Day'),
    '2027-05-07': closed('Day after Ascension'),
    '2027-05-17': closed('Whit Monday'),
  },
  OL: {
    ...EUROPE,
    ...eveClosed,
    '2027-03-24': early('Wednesday before Easter', 13),
    '2027-03-25': closed('Maundy Thursday'),
    '2027-05-06': closed('Ascension Day'),
    '2027-05-17': closed('Constitution Day'),
  },
  ST: {
    ...EUROPE,
    ...eveClosed,
    '2027-01-05': early('Day before Epiphany', 12, 55),
    '2027-01-06': closed('Epiphany'),
    '2027-03-25': early('Maundy Thursday', 12, 55),
    '2027-04-30': early('Walpurgis Night', 12, 55),
    '2027-05-05': early('Day before Ascension', 12, 55),
    '2027-05-06': closed('Ascension Day'),
    '2027-06-25': closed('Midsummer Eve'),
    '2027-11-05': early("All Saints' Eve", 12, 55),
  },
  HE: {
    ...EUROPE,
    ...eveClosed,
    '2027-01-06': closed('Epiphany'),
    '2027-05-06': closed('Ascension Day'),
    '2027-06-25': closed('Midsummer Eve'),
    '2027-12-06': closed('Independence Day'),
  },
  JSE: {
    ...EUROPE,
    ...eveEarly(11, 50),
    '2027-03-22': closed('Human Rights Day (observed)'),
    '2027-04-27': closed('Freedom Day'),
    '2027-06-16': closed('Youth Day'),
    '2027-08-09': closed("National Women's Day"),
    '2027-09-24': closed('Heritage Day'),
    '2027-12-16': closed('Day of Reconciliation'),
    '2027-12-27': closed('Day of Goodwill (observed)'),
  },
  TO: {
    ...CHRISTMAS_2026,
    '2026-12-24': early('Christmas Eve', 13),
    '2026-12-28': closed('Boxing Day (observed)'),
    '2027-02-15': closed('Family Day'),
    '2027-03-26': closed('Good Friday'),
    '2027-05-24': closed('Victoria Day'),
    '2027-07-01': closed('Canada Day'),
    '2027-08-02': closed('Civic Holiday'),
    '2027-09-06': closed('Labour Day'),
    '2027-10-11': closed('Thanksgiving Day'),
    '2027-12-24': early('Christmas Eve', 13),
    '2027-12-27': closed('Christmas Day (observed)'),
    '2027-12-28': closed('Boxing Day (observed)'),
  },
  AU: {
    ...CHRISTMAS_2026,
    ...eveEarly(14, 10),
    '2026-12-28': closed('Boxing Day (observed)'),
    '2027-01-26': closed('Australia Day'),
    '2027-03-26': closed('Good Friday'),
    '2027-03-29': closed('Easter Monday'),
    '2027-06-14': closed("King's Birthday"),
    '2027-12-27': closed('Christmas Day (observed)'),
    '2027-12-28': closed('Boxing Day (observed)'),
  },
  HK: {
    ...CHRISTMAS_2026,
    ...eveEarly(12, 0),
    '2027-02-05': early("Lunar New Year's Eve", 12),
    '2027-02-08': closed('Lunar New Year'),
    '2027-02-09': closed('Lunar New Year'),
    '2027-03-26': closed('Good Friday'),
    '2027-03-29': closed('Easter Monday'),
    '2027-04-05': closed('Ching Ming Festival'),
    '2027-05-13': closed("Buddha's Birthday"),
    '2027-06-09': closed('Tuen Ng Festival'),
    '2027-07-01': closed('HKSAR Establishment Day'),
    '2027-09-16': closed('Day after Mid-Autumn Festival'),
    '2027-10-01': closed('National Day'),
    '2027-10-08': closed('Chung Yeung Festival'),
    '2027-12-27': closed('Christmas (observed)'),
  },
  TSE: {
    ...NEW_YEAR_2027,
    '2026-12-31': closed('Market Holiday'),
    '2027-01-11': closed('Coming of Age Day'),
    '2027-02-11': closed('National Foundation Day'),
    '2027-02-23': closed("Emperor's Birthday"),
    '2027-03-22': closed('Vernal Equinox (observed)'),
    '2027-04-29': closed('Showa Day'),
    '2027-05-03': closed('Constitution Memorial Day'),
    '2027-05-04': closed('Greenery Day'),
    '2027-05-05': closed("Children's Day"),
    '2027-07-19': closed('Marine Day'),
    '2027-08-11': closed('Mountain Day'),
    '2027-09-20': closed('Respect for the Aged Day'),
    '2027-09-23': closed('Autumnal Equinox'),
    '2027-10-11': closed('Sports Day'),
    '2027-11-03': closed('Culture Day'),
    '2027-11-23': closed('Labor Thanksgiving Day'),
    '2027-12-31': closed('Market Holiday'),
  },
  KO: {
    ...CHRISTMAS_2026,
    '2026-12-31': closed('Year-end closing'),
    '2027-02-08': closed('Lunar New Year'),
    '2027-02-09': closed('Lunar New Year (substitute)'),
    '2027-03-01': closed('Independence Movement Day'),
    '2027-05-05': closed("Children's Day"),
    '2027-05-13': closed("Buddha's Birthday"),
    '2027-08-16': closed('Liberation Day (substitute)'),
    '2027-09-14': closed('Chuseok'),
    '2027-09-15': closed('Chuseok'),
    '2027-09-16': closed('Chuseok'),
    '2027-10-04': closed('National Foundation Day (substitute)'),
    '2027-10-11': closed('Hangul Day (substitute)'),
    '2027-12-27': closed('Christmas Day (substitute)'),
    '2027-12-31': closed('Year-end closing'),
  },
  SHG: CHINA,
  SHE: CHINA,
  SGX: {
    ...CHRISTMAS_2026,
    '2026-12-24': early('Christmas Eve', 12),
    '2026-12-31': early("New Year's Eve", 12),
  },
  NSE: { '2026-12-25': closed('Christmas Day') },
  SA: {
    ...CHRISTMAS_2026,
    '2026-12-24': closed('Christmas Eve'),
    '2026-12-31': closed("New Year's Eve"),
  },
  MX: {
    ...CHRISTMAS_2026,
    '2027-02-01': closed('Constitution Day (observed)'),
    '2027-03-15': closed("Benito Juárez's Birthday (observed)"),
    '2027-03-25': closed('Holy Thursday'),
    '2027-03-26': closed('Good Friday'),
    '2027-09-16': closed('Independence Day'),
    '2027-11-02': closed('Day of the Dead'),
    '2027-11-15': closed('Revolution Day (observed)'),
  },
  TWSE: {
    ...CHRISTMAS_2026,
    '2026-12-25': closed('Constitution Day'),
    '2027-02-02': closed('Settlement only before Lunar New Year'),
    '2027-02-03': closed('Settlement only before Lunar New Year'),
    '2027-02-04': closed('Lunar New Year'),
    '2027-02-05': closed('Lunar New Year'),
    '2027-02-08': closed('Lunar New Year'),
    '2027-02-09': closed('Lunar New Year (adjusted)'),
    '2027-02-10': closed('Lunar New Year (adjusted)'),
    '2027-03-01': closed('Peace Memorial Day (adjusted)'),
    '2027-04-05': closed('Tomb Sweeping Day'),
    '2027-04-06': closed("Children's Day (adjusted)"),
    '2027-04-30': closed('Labor Day (adjusted)'),
    '2027-06-09': closed('Dragon Boat Festival'),
    '2027-09-15': closed('Mid-Autumn Festival'),
    '2027-09-28': closed("Confucius' Birthday"),
    '2027-10-11': closed('National Day (adjusted)'),
    '2027-10-25': closed('Taiwan Restoration Day'),
    '2027-12-24': closed('Constitution Day (adjusted)'),
    '2027-12-31': closed("New Year's Day (adjusted)"),
  },
});
