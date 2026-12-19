import { describe, it, expect } from 'vitest';
import {
  getLocalTime,
  getMarketStatus,
  getItemMarketSessionStatus,
  isMarketOpen,
  resolveSession,
} from '../../src/index.js';

const NY = 'America/New_York';
const LONDON = 'Europe/London';
const TOKYO = 'Asia/Tokyo';
const US_HOURS = { open: 9, close: 16 };
const US_MARKET = {
  timezone: NY,
  workingHours: US_HOURS,
  marketCode: 'US',
  exchangeCode: 'INDX',
};

/** @param {string} isoUtc */
function at(isoUtc) {
  return new Date(isoUtc);
}

describe('getLocalTime', () => {
  it('formats winter EST wall clock', () => {
    expect(getLocalTime(NY, at('2024-01-16T14:30:00.000Z'))).toBe('09:30');
  });

  it('formats summer EDT wall clock', () => {
    expect(getLocalTime(NY, at('2024-07-15T13:30:00.000Z'))).toBe('09:30');
  });

  it('returns placeholder for invalid timezone', () => {
    expect(getLocalTime('Not/A_Zone')).toBe('--:--');
  });
});

describe('getMarketStatus — legacy whole-hour sessions', () => {
  it('is open mid-session on a winter weekday', () => {
    expect(getMarketStatus(NY, US_HOURS, at('2024-01-16T15:00:00.000Z'))).toEqual({
      isOpen: true,
      message: null,
      reason: 'regular',
      holidayName: null,
    });
  });

  it('is open at exactly session open (inclusive)', () => {
    expect(isMarketOpen(NY, US_HOURS, at('2024-01-16T14:00:00.000Z'))).toBe(true);
  });

  it('is closed at exactly session close (exclusive)', () => {
    expect(isMarketOpen(NY, US_HOURS, at('2024-01-16T21:00:00.000Z'))).toBe(false);
  });

  it('counts minutes until open', () => {
    const status = getMarketStatus(NY, US_HOURS, at('2024-01-16T13:45:00.000Z'));
    expect(status.message).toBe('Opens in 0h 15m');
  });

  it('Saturday counts until Monday open', () => {
    const status = getMarketStatus(NY, US_HOURS, at('2024-01-20T15:00:00.000Z'));
    expect(status.message).toBe('Opens in 47h 0m');
  });
});

describe('getMarketStatus — US market holidays and precise hours', () => {
  it('is closed all day on MLK Day', () => {
    const status = getItemMarketSessionStatus(US_MARKET, at('2024-01-15T15:00:00.000Z'));
    expect(status.isOpen).toBe(false);
    expect(status.holidayName).toMatch(/Martin Luther King/i);
  });

  it('opens at 09:30 Eastern, not 09:00', () => {
    expect(getItemMarketSessionStatus(US_MARKET, at('2024-01-16T14:29:00.000Z')).isOpen).toBe(
      false,
    );
    expect(getItemMarketSessionStatus(US_MARKET, at('2024-01-16T14:30:00.000Z')).isOpen).toBe(
      true,
    );
  });

  it('closes early on day after Thanksgiving', () => {
    // 12:30 EST still open; 13:00 close on early-close day
    expect(getItemMarketSessionStatus(US_MARKET, at('2024-11-29T17:30:00.000Z')).isOpen).toBe(
      true,
    );
    expect(getItemMarketSessionStatus(US_MARKET, at('2024-11-29T18:01:00.000Z')).isOpen).toBe(
      false,
    );
    const status = getItemMarketSessionStatus(US_MARKET, at('2024-11-29T17:30:00.000Z'));
    expect(status.reason).toBe('earlyClose');
  });

  it('is closed on Christmas Day', () => {
    const status = getItemMarketSessionStatus(US_MARKET, at('2024-12-25T15:00:00.000Z'));
    expect(status.isOpen).toBe(false);
    expect(status.holidayName).toMatch(/Christmas Day/i);
  });
});

describe('getMarketStatus — Hong Kong lunch break', () => {
  const HK = {
    timezone: 'Asia/Hong_Kong',
    workingHours: { open: 9, close: 16 },
    exchangeCode: 'XHKG',
  };

  it('is closed during lunch', () => {
    expect(getItemMarketSessionStatus(HK, at('2024-01-16T04:30:00.000Z')).isOpen).toBe(false);
  });

  it('is open after lunch', () => {
    expect(getItemMarketSessionStatus(HK, at('2024-01-16T06:00:00.000Z')).isOpen).toBe(true);
  });
});

describe('getMarketStatus — DST and cross-timezone', () => {
  it('spring-forward Monday still evaluates local session', () => {
    expect(isMarketOpen(NY, US_HOURS, at('2024-03-11T14:00:00.000Z'))).toBe(true);
  });

  it('evaluates Tokyo and New York independently', () => {
    const instant = at('2024-01-14T20:00:00.000Z');
    expect(getMarketStatus(NY, US_HOURS, instant).isOpen).toBe(false);
    expect(getMarketStatus(TOKYO, { open: 9, close: 15 }, instant).isOpen).toBe(false);
  });

  it('London winter vs summer offset', () => {
    expect(
      isMarketOpen(LONDON, { open: 8, close: 16 }, at('2024-01-16T10:00:00.000Z')),
    ).toBe(true);
    expect(
      isMarketOpen(LONDON, { open: 8, close: 16 }, at('2024-07-15T09:00:00.000Z')),
    ).toBe(true);
  });
});

describe('resolveSession object input', () => {
  it('accepts market object as first argument', () => {
    const status = getMarketStatus(US_MARKET, at('2024-01-15T15:00:00.000Z'));
    expect(status.isOpen).toBe(false);
  });

  it('builds precise session from resolveSession', () => {
    const session = resolveSession(US_MARKET);
    expect(session.open).toEqual({ hour: 9, minute: 30 });
    expect(session.close).toEqual({ hour: 16, minute: 0 });
    expect(session.holidays['2024-07-04']).toBeDefined();
  });
});

describe('getMarketStatus — invalid input', () => {
  it('returns safe fallback for bad timezone', () => {
    expect(getMarketStatus('Invalid/Zone', US_HOURS)).toEqual({
      isOpen: false,
      message: '--',
      reason: 'unknown',
      holidayName: null,
    });
  });
});
