import { describe, expect, it } from 'vitest';
import {
  getSymbolSessionStatus,
  holidayCalendarCoverage,
  holidayCalendarKnownThrough,
  lookupStockExchangeSession,
} from '../../src/index.js';
import { INTERNATIONAL_EXCHANGE_HOLIDAYS } from '../../src/catalog/internationalHolidays.js';

const open = (symbol, at) =>
  getSymbolSessionStatus(symbol, new Date(at)).isOpen;

describe('holidays outside the US', () => {
  it('lists only weekdays, for exchanges the session catalog knows', () => {
    for (const [code, days] of Object.entries(
      INTERNATIONAL_EXCHANGE_HOLIDAYS,
    )) {
      expect(lookupStockExchangeSession(code)?.exchangeCode, code).toBe(code);
      for (const date of Object.keys(days)) {
        const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
        expect([0, 6], `${code} ${date}`).not.toContain(weekday);
      }
    }
  });

  it('closes the exchanges that hold Christmas Day 2026', () => {
    for (const suffix of ['PA', 'XETRA', 'F', 'OL', 'ST', 'CO', 'VI', 'IR']) {
      expect(open(`X.${suffix}`, '2026-12-25T10:00:00Z'), suffix).toBe(false);
      expect(open(`X.${suffix}`, '2026-12-23T10:00:00Z'), suffix).toBe(true);
    }
    expect(open('X.KO', '2026-12-25T02:00:00Z')).toBe(false);
    expect(open('X.TO', '2026-12-28T16:00:00Z')).toBe(false);
    // China trades on Christmas Day.
    expect(open('X.SHG', '2026-12-25T02:00:00Z')).toBe(true);
  });

  it('runs Berlin (.BE) on the German calendar, not the Belgian one', () => {
    expect(open('X.BE', '2026-12-24T10:00:00Z')).toBe(false);
    expect(open('X.BR', '2026-12-24T10:00:00Z')).toBe(true);
  });

  it('ends a half day early', () => {
    expect(open('X.PA', '2026-12-24T12:30:00Z')).toBe(true);
    expect(open('X.PA', '2026-12-24T13:30:00Z')).toBe(false);
    expect(open('X.XETRA', '2026-12-30T13:30:00Z')).toBe(false);
    expect(open('X.HK', '2026-12-24T06:00:00Z')).toBe(false);
  });
});

describe('holiday calendar coverage', () => {
  it('is known through the last listed date, per exchange', () => {
    expect(
      holidayCalendarCoverage('600028.SHG', new Date('2027-01-01T03:00:00Z')),
    ).toMatchObject({
      exchange: 'SHG',
      known: true,
    });
    expect(
      holidayCalendarCoverage('600028.SHG', new Date('2027-01-04T03:00:00Z')),
    ).toMatchObject({
      exchange: 'SHG',
      localDate: '2027-01-04',
      knownThrough: '2027-01-01',
      known: false,
    });
    expect(
      holidayCalendarCoverage('8HI.F', new Date('2027-06-01T10:00:00Z')).known,
    ).toBe(true);
    expect(
      holidayCalendarCoverage('8HI.F', new Date('2028-01-03T10:00:00Z')).known,
    ).toBe(false);
    expect(
      holidayCalendarCoverage('AAPL.US', new Date('2028-06-01T15:00:00Z'))
        .known,
    ).toBe(true);
    expect(holidayCalendarKnownThrough('KO')).toBe('2027-05-02');
  });

  it('reads the local date, not the UTC one', () => {
    // 2 January 2027 00:30 in Shanghai is still 1 January in UTC.
    expect(
      holidayCalendarCoverage('600028.SHG', new Date('2027-01-01T16:30:00Z'))
        .known,
    ).toBe(false);
  });

  it('is null for an exchange with no bundled calendar', () => {
    expect(
      holidayCalendarCoverage('TEVA.TA', new Date('2027-06-01T10:00:00Z'))
        .known,
    ).toBeNull();
  });
});
