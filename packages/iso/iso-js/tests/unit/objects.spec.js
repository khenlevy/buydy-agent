import { describe, it, expect } from 'vitest';
import { isPlainObject, pickDefined } from '../../src/objects.js';

describe('objects', () => {
  it('isPlainObject', () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject(null)).toBe(false);
  });

  it('pickDefined', () => {
    expect(pickDefined({ a: 1, b: undefined, c: 0 }, ['a', 'b', 'c'])).toEqual({
      a: 1,
      c: 0,
    });
  });
});
