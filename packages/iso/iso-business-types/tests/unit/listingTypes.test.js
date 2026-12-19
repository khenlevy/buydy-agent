import test from 'node:test';
import assert from 'node:assert/strict';
import { isCommonStock, isIndexSymbol, normalizeListingType } from '../../src/listingTypes.js';

test('listing types compare case- and separator-insensitively', () => {
  assert.equal(normalizeListingType('common_stock'), 'COMMON STOCK');
  assert.ok(isCommonStock('Common Stock'));
  assert.ok(isCommonStock('COMMON STOCK'));
  assert.ok(!isCommonStock('ETF'));
  assert.ok(!isCommonStock('STOCK'));
  assert.ok(isIndexSymbol('index'));
});
