import { describe, it, expect } from 'vitest';
import {
  parseIsoDateToUtcMs,
  startOfUtcDayMs,
  endOfUtcDayMs,
  clampDateMsToRange,
  utcYear,
  utcMonthDiff,
  addUtcYears,
} from '../../src/time.js';

describe('time', () => {
  it('parseIsoDateToUtcMs', () => {
    const t = parseIsoDateToUtcMs('2020-01-15T12:00:00.000Z');
    expect(t).toBe(Date.parse('2020-01-15T12:00:00.000Z'));
    expect(parseIsoDateToUtcMs('')).toBeNull();
    expect(parseIsoDateToUtcMs('not-a-date')).toBeNull();
  });

  it('startOfUtcDayMs and endOfUtcDayMs', () => {
    const noon = Date.UTC(2020, 0, 15, 12, 0, 0);
    const start = startOfUtcDayMs(noon);
    expect(start).toBe(Date.UTC(2020, 0, 15, 0, 0, 0, 0));
    expect(endOfUtcDayMs(noon)).toBe(start + 24 * 60 * 60 * 1000 - 1);
  });

  it('utcYear and addUtcYears stay on the UTC calendar', () => {
    expect(utcYear('2024-01-01')).toBe(2024);
    expect(utcYear(new Date('2024-01-01T00:00:00.000Z'))).toBe(2024);
    expect(utcYear('not-a-date')).toBeNull();
    const shifted = addUtcYears(new Date('2024-01-01T00:00:00.000Z'), -1);
    expect(shifted.toISOString()).toBe('2023-01-01T00:00:00.000Z');
    expect(addUtcYears('not-a-date', -1)).toBeNull();
    expect(utcMonthDiff('2024-09-30', '2023-09-30')).toBe(12);
    expect(utcMonthDiff('not-a-date', '2023-09-30')).toBeNull();
  });

  it('clampDateMsToRange', () => {
    const min = 10;
    const max = 20;
    expect(clampDateMsToRange(5, min, max)).toBe(10);
    expect(clampDateMsToRange(15, min, max)).toBe(15);
    expect(clampDateMsToRange(25, min, max)).toBe(20);
  });
});
