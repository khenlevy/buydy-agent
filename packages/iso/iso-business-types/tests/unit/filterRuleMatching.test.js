import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  listIncludesValue,
  rowMatchesFilterRules,
} from '../../src/filterRuleMatching.js';

const rule = (field, op, value) => ({ field, op, value });
const row = { a: 5, s: 'Technology', n: '7', z: null };
const m = (filters, options) => rowMatchesFilterRules(filters, row, options);

describe('listIncludesValue', () => {
  it('matches strictly or numerically', () => {
    assert.equal(listIncludesValue(['x', 7], 'x'), true);
    assert.equal(listIncludesValue([7], '7'), true);
    assert.equal(listIncludesValue(['7.0'], 7), true);
    assert.equal(listIncludesValue(['a'], 'b'), false);
    assert.equal(listIncludesValue('7', 7), false);
  });
});

describe('rowMatchesFilterRules', () => {
  it('passes empty or missing rule lists', () => {
    assert.equal(m([]), true);
    assert.equal(m(undefined), true);
  });

  it('applies each operator', () => {
    assert.equal(m([rule('a', 'eq', '5')]), true);
    assert.equal(m([rule('a', 'gte', 5), rule('a', 'lte', 5)]), true);
    assert.equal(m([rule('a', 'gt', 5)]), false);
    assert.equal(m([rule('a', 'lt', 6)]), true);
    assert.equal(m([rule('a', 'gte', 'x')]), false);
    assert.equal(m([rule('n', 'in', [7])]), true);
    assert.equal(m([rule('n', 'in', '7')]), false);
    assert.equal(m([rule('n', 'notIn', [7])]), false);
    assert.equal(m([rule('n', 'notIn', 'x')]), false);
    assert.equal(m([rule('s', 'contains', 'TECH')]), true);
    assert.equal(m([rule('a', 'between', [1, 5])]), true);
    assert.equal(m([rule('a', 'between', [6, 9])]), false);
    assert.equal(m([rule('a', 'between', [1])]), false);
  });

  it('fails malformed rules and unknown operators', () => {
    assert.equal(m([{ op: 'eq', value: 1 }]), false);
    assert.equal(m([rule('a', 1, 1)]), false);
    assert.equal(m([rule('a', 'nope', 1)]), false);
    assert.equal(m([rule('a', 'toString', 1)]), false);
  });

  it('skips rules on unknown fields only when isKnownField is given', () => {
    const isKnownField = (f) => f !== 'ghost';
    assert.equal(m([rule('ghost', 'eq', 1)]), false);
    assert.equal(m([rule('ghost', 'eq', 1)], { isKnownField }), true);
    assert.equal(m([rule('ghost', 'nope', 1)], { isKnownField }), true);
    assert.equal(m([rule('a', 'eq', 1)], { isKnownField }), false);
  });

  it('keeps current null-cell behaviour (null coerces to 0)', () => {
    assert.equal(m([rule('z', 'eq', 0)]), true);
    assert.equal(m([rule('z', 'gte', 0)]), true);
    assert.equal(m([rule('z', 'contains', 'x')]), false);
    assert.equal(m([rule('z', 'in', [0])]), true);
  });
});
