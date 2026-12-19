import { describe, it, expect } from 'vitest';
import {
  boundedIntIssue,
  isOffValue,
  isOnValue,
  parseBoundedInt,
  parseCsvList,
} from '../../src/index.js';

describe('isOffValue / isOnValue', () => {
  it('recognises every spelling, case and whitespace insensitive', () => {
    for (const v of ['0', 'false', 'no', 'off', ' OFF ']) expect(isOffValue(v)).toBe(true);
    for (const v of ['1', 'true', 'yes', 'on', ' On ']) expect(isOnValue(v)).toBe(true);
  });

  it('treats unset and unknown values as neither', () => {
    for (const v of [undefined, null, '', 'auto', 'maybe']) {
      expect(isOffValue(v)).toBe(false);
      expect(isOnValue(v)).toBe(false);
    }
  });
});

describe('parseCsvList', () => {
  it('trims and drops blanks', () => {
    expect(parseCsvList(' a , ,b ')).toEqual(['a', 'b']);
    expect(parseCsvList(undefined)).toEqual([]);
    expect(parseCsvList(',')).toEqual([]);
  });
});

describe('parseBoundedInt', () => {
  it('uses the fallback for unset, blank and non-numeric values (blank is not 0)', () => {
    for (const v of [undefined, '', '  ', 'abc']) expect(parseBoundedInt(v, { fallback: 20 })).toBe(20);
  });

  it('floors, caps at max, and falls back or clamps below min', () => {
    expect(parseBoundedInt('7.9', { fallback: 1 })).toBe(7);
    expect(parseBoundedInt('999', { fallback: 1, max: 50 })).toBe(50);
    expect(parseBoundedInt('0', { fallback: 5, min: 1 })).toBe(5);
    expect(parseBoundedInt('0', { fallback: 5, min: 1, belowMin: 'clamp' })).toBe(1);
  });
});

describe('boundedIntIssue', () => {
  it('is null for unset, blank and in-range values', () => {
    for (const v of [undefined, '', ' ', '5', '7.9']) expect(boundedIntIssue(v, { min: 1, max: 10 })).toBe(null);
  });

  it('names why parseBoundedInt would not use the value', () => {
    expect(boundedIntIssue('abc')).toBe('not_a_number');
    expect(boundedIntIssue('0.5', { min: 1 })).toBe('below_min');
    expect(boundedIntIssue('-3')).toBe('below_min');
    expect(boundedIntIssue('11', { max: 10 })).toBe('above_max');
    expect(boundedIntIssue('10.9', { max: 10 })).toBe(null);
  });
});
