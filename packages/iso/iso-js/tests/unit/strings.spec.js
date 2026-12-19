import { describe, it, expect } from 'vitest';
import {
  isNonEmptyString,
  emptyToNull,
  normalizeWhitespace,
  toTrimmedLower,
  splitDotPath,
  joinDotPath,
  escapeRegExp,
} from '../../src/strings.js';

describe('strings', () => {
  it('isNonEmptyString', () => {
    expect(isNonEmptyString('a')).toBe(true);
    expect(isNonEmptyString('')).toBe(false);
    expect(isNonEmptyString(1)).toBe(false);
  });

  it('emptyToNull', () => {
    expect(emptyToNull('')).toBeNull();
    expect(emptyToNull('x')).toBe('x');
    expect(emptyToNull(null)).toBeNull();
  });

  it('normalizeWhitespace', () => {
    expect(normalizeWhitespace('  a  b  ')).toBe('a b');
  });

  it('toTrimmedLower', () => {
    expect(toTrimmedLower('  AbC ')).toBe('abc');
  });

  it('splitDotPath and joinDotPath', () => {
    expect(splitDotPath('a.b.c')).toEqual(['a', 'b', 'c']);
    expect(splitDotPath('')).toEqual([]);
    expect(joinDotPath(['a', 'b'])).toBe('a.b');
  });

  it('escapeRegExp', () => {
    expect(escapeRegExp('S&P 500 (x).*')).toBe('S&P 500 \\(x\\)\\.\\*');
    expect(new RegExp(escapeRegExp('a+b')).test('a+b')).toBe(true);
    expect(escapeRegExp(null)).toBe('');
  });
});
