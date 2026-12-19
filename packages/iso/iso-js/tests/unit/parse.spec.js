import { describe, it, expect } from 'vitest';
import {
  parseNonNegativeInt,
  toFiniteNonNegativeNumber,
  parseFiniteNumber,
  parseFiniteNumberOrNullOnEmpty,
  parsePositiveIntDefault,
  parseIntInRange,
  finiteOrNull,
  ratioOrNull,
  roundToDecimals,
  parsePercentString,
} from '../../src/parse.js';

describe('parseNonNegativeInt', () => {
  it('rejects negatives and non-numeric', () => {
    expect(parseNonNegativeInt('-1', 7)).toBe(7);
    expect(parseNonNegativeInt('abc', 3)).toBe(3);
    expect(parseNonNegativeInt('10', 0)).toBe(10);
  });

  it('accepts zero and numeric strings', () => {
    expect(parseNonNegativeInt('0', 99)).toBe(0);
    expect(parseNonNegativeInt(0, 99)).toBe(0);
  });

  it('truncates float strings via parseInt', () => {
    expect(parseNonNegativeInt('3.9', 1)).toBe(3);
  });

  it('rejects Infinity', () => {
    expect(parseNonNegativeInt(Infinity, 2)).toBe(2);
  });
});

describe('toFiniteNonNegativeNumber', () => {
  it('returns finite non-negative numbers', () => {
    expect(toFiniteNonNegativeNumber(42, 0)).toBe(42);
    expect(toFiniteNonNegativeNumber('50', 0)).toBe(50);
  });

  it('uses fallback for negative, NaN, Infinity', () => {
    expect(toFiniteNonNegativeNumber(-1, 9)).toBe(9);
    expect(toFiniteNonNegativeNumber(NaN, 9)).toBe(9);
    expect(toFiniteNonNegativeNumber(Infinity, 9)).toBe(9);
  });

  it('defaults fallback to 0', () => {
    expect(toFiniteNonNegativeNumber('x')).toBe(0);
  });
});

describe('parseFiniteNumber', () => {
  it('returns finite numbers or fallback', () => {
    expect(parseFiniteNumber('3.5', 0)).toBe(3.5);
    expect(parseFiniteNumber(NaN, -1)).toBe(-1);
    expect(parseFiniteNumber(Infinity, null)).toBe(null);
  });
});

describe('parseFiniteNumberOrNullOnEmpty', () => {
  it('maps nullish and empty string to null', () => {
    expect(parseFiniteNumberOrNullOnEmpty(null)).toBeNull();
    expect(parseFiniteNumberOrNullOnEmpty(undefined)).toBeNull();
    expect(parseFiniteNumberOrNullOnEmpty('')).toBeNull();
  });

  it('parses finite numbers', () => {
    expect(parseFiniteNumberOrNullOnEmpty('12.3')).toBe(12.3);
    expect(parseFiniteNumberOrNullOnEmpty(0)).toBe(0);
  });

  it('returns null for non-finite', () => {
    expect(parseFiniteNumberOrNullOnEmpty('x')).toBeNull();
  });
});

describe('parsePositiveIntDefault', () => {
  it('requires integer > 0', () => {
    expect(parsePositiveIntDefault('10', 5)).toBe(10);
    expect(parsePositiveIntDefault('0', 5)).toBe(5);
    expect(parsePositiveIntDefault('-2', 5)).toBe(5);
    expect(parsePositiveIntDefault('abc', 5)).toBe(5);
  });
});

describe('parseIntInRange', () => {
  it('clamps parsed int', () => {
    expect(parseIntInRange('5', 1, 10, 99)).toBe(5);
    expect(parseIntInRange('0', 1, 10, 99)).toBe(1);
    expect(parseIntInRange('99', 1, 10, 99)).toBe(10);
    expect(parseIntInRange('x', 1, 10, 99)).toBe(99);
  });
});

describe('finiteOrNull', () => {
  it('keeps only finite numbers', () => {
    expect(finiteOrNull(2)).toBe(2);
    expect(finiteOrNull(NaN)).toBeNull();
    expect(finiteOrNull('1')).toBeNull();
  });
});

describe('ratioOrNull', () => {
  it('divides or null', () => {
    expect(ratioOrNull(10, 2)).toBe(5);
    expect(ratioOrNull(10, 0)).toBeNull();
    expect(ratioOrNull(NaN, 2)).toBeNull();
  });
});

describe('roundToDecimals', () => {
  it('rounds to decimal places', () => {
    expect(roundToDecimals(1.2345, 2)).toBe(1.23);
    expect(roundToDecimals(1.236, 2)).toBe(1.24);
  });
});

describe('parsePercentString', () => {
  it('parses percent suffix', () => {
    expect(parsePercentString('12.5%')).toBe(0.125);
    expect(parsePercentString('  0% ')).toBe(0);
    expect(parsePercentString('nope')).toBeNull();
  });
});
