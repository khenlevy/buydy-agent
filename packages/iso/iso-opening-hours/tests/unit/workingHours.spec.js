import { describe, it, expect } from 'vitest';
import {
  DEFAULT_WORKING_HOURS,
  normalizeWorkingHours,
  formatWorkingHoursRange,
  shortTimezoneLabel,
} from '../../src/workingHours.js';

describe('workingHours', () => {
  it('normalizeWorkingHours applies defaults', () => {
    expect(normalizeWorkingHours(null)).toEqual(DEFAULT_WORKING_HOURS);
    expect(normalizeWorkingHours(undefined)).toEqual(DEFAULT_WORKING_HOURS);
    expect(normalizeWorkingHours({})).toEqual(DEFAULT_WORKING_HOURS);
    expect(normalizeWorkingHours({ open: 8 })).toEqual({ open: 8, close: 16 });
    expect(normalizeWorkingHours({ close: 17 })).toEqual({ open: 9, close: 17 });
  });

  it('formatWorkingHoursRange pads whole hours', () => {
    expect(formatWorkingHoursRange({ open: 9, close: 16 })).toBe('09:00–16:00');
    expect(formatWorkingHoursRange({ open: 8, close: 17 })).toBe('08:00–17:00');
  });

  it('shortTimezoneLabel uses last IANA segment', () => {
    expect(shortTimezoneLabel('Europe/Brussels')).toBe('Brussels');
    expect(shortTimezoneLabel('America/New_York')).toBe('New York');
    expect(shortTimezoneLabel('—')).toBe('—');
    expect(shortTimezoneLabel(null)).toBe('—');
  });
});
