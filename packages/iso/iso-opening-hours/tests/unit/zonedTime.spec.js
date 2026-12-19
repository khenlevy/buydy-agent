import { describe, it, expect } from 'vitest';
import {
  getZonedDateParts,
  getZonedLocalDateKey,
  isWeekendWeekday,
  minutesOfDay,
  formatOpensInMessage,
} from '../../src/zonedTime.js';

const NY = 'America/New_York';

function at(isoUtc) {
  return new Date(isoUtc);
}

describe('getZonedDateParts', () => {
  it('reads local weekday across the international date line', () => {
    const instant = at('2024-01-14T20:00:00.000Z');
    expect(getZonedDateParts(NY, instant).weekday).toBe('Sun');
    expect(getZonedDateParts('Asia/Tokyo', instant).weekday).toBe('Mon');
  });
});

describe('getZonedLocalDateKey', () => {
  it('returns local YYYY-MM-DD', () => {
    expect(getZonedLocalDateKey(NY, at('2024-01-16T14:30:00.000Z'))).toBe('2024-01-16');
  });
});

describe('formatOpensInMessage', () => {
  it('formats hours and minutes', () => {
    expect(formatOpensInMessage(15)).toBe('Opens in 0h 15m');
    expect(formatOpensInMessage(64 * 60)).toBe('Opens in 64h 0m');
  });
});

describe('isWeekendWeekday', () => {
  it('flags Sat and Sun only', () => {
    expect(isWeekendWeekday('Sat')).toBe(true);
    expect(isWeekendWeekday('Fri')).toBe(false);
  });
});

describe('minutesOfDay', () => {
  it('combines hour and minute', () => {
    expect(minutesOfDay(9, 30)).toBe(570);
  });
});
