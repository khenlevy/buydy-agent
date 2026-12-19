import { describe, it, expect } from 'vitest';
import { mapEodhdV2ExchangeDetails } from '../../src/eodhdMapper.js';
import { getMarketStatus } from '../../src/marketClock.js';

describe('mapEodhdV2ExchangeDetails', () => {
  it('maps US exchange with holidays and precise hours', () => {
    const session = mapEodhdV2ExchangeDetails({
      data: {
        Name: 'NYSE / NASDAQ',
        Code: 'US',
        Timezone: 'America/New_York',
        TradingHours: {
          Open: '09:30:00',
          Close: '16:00:00',
          WorkingDays: 'Mon, Tue, Wed, Thu, Fri',
        },
        ExchangeHolidays: {
          '2026-01-01': { Holiday: "New Year's Day", Type: 'Official' },
          '2026-11-27': {
            Holiday: 'Day after Thanksgiving',
            Type: 'EarlyClose',
            EarlyClose: '13:00:00',
          },
        },
      },
    });

    expect(session.open).toEqual({ hour: 9, minute: 30 });
    expect(session.holidays['2026-01-01']?.type).toBe('official');
    expect(session.holidays['2026-11-27']?.close).toEqual({ hour: 13, minute: 0 });
  });

  it('maps Hong Kong lunch break', () => {
    const session = mapEodhdV2ExchangeDetails({
      data: {
        Timezone: 'Asia/Hong_Kong',
        TradingHours: {
          Open: '09:30:00',
          Close: '16:00:00',
          WorkingDays: 'Mon, Tue, Wed, Thu, Fri',
          LunchBreakStart: '12:00:00',
          LunchBreakEnd: '13:00:00',
        },
        ExchangeHolidays: {},
      },
    });

    expect(session.lunchBreak?.start).toEqual({ hour: 12, minute: 0 });
    expect(
      getMarketStatus(
        { timezone: session.timezone, session },
        new Date('2024-01-16T04:30:00.000Z'),
      ).isOpen,
    ).toBe(false);
  });
});
