import { describe, expect, it } from 'vitest';
import {
  US_EXCHANGE_HOLIDAYS,
  getSessionStatus,
  resolveSessionFromSymbol,
} from '../../src/index.js';

/** Years the bundled NYSE calendar must cover. Add the next year each December. */
const COVERED_YEARS = [2026, 2027, 2028];

describe('US holiday calendar', () => {
  it('has every NYSE full-day holiday for each covered year', () => {
    for (const year of COVERED_YEARS) {
      const official = Object.entries(US_EXCHANGE_HOLIDAYS).filter(
        ([date, h]) => date.startsWith(`${year}-`) && h.type === 'official',
      );
      // 10 a year, except 2028 when New Year's Day falls on a Saturday and is not observed.
      expect(official.length, String(year)).toBe(year === 2028 ? 9 : 10);
    }
  });

  it('lists only weekdays, since a weekend holiday closes nothing', () => {
    for (const date of Object.keys(US_EXCHANGE_HOLIDAYS)) {
      const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
      expect([0, 6], date).not.toContain(weekday);
    }
  });

  it('closes NYSE on observed holidays and early on the day after Thanksgiving', () => {
    const session = resolveSessionFromSymbol('AAPL.US');
    // 2026-07-03 is Independence Day observed (July 4 is a Saturday): closed all day.
    expect(getSessionStatus(session, new Date('2026-07-03T15:00:00Z')).isOpen).toBe(false);
    // 2027-01-01 New Year's Day, 11:00 New York.
    expect(getSessionStatus(session, new Date('2027-01-01T16:00:00Z')).isOpen).toBe(false);
    // 2027-11-26 closes at 13:00 New York: open at 12:00, closed at 14:00.
    expect(getSessionStatus(session, new Date('2027-11-26T17:00:00Z')).isOpen).toBe(true);
    expect(getSessionStatus(session, new Date('2027-11-26T19:00:00Z')).isOpen).toBe(false);
    // 2027-12-31 is a normal trading day (2028-01-01 is not observed).
    expect(getSessionStatus(session, new Date('2027-12-31T16:00:00Z')).isOpen).toBe(true);
  });
});
