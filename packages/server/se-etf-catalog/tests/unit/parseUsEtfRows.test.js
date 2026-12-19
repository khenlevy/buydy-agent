import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUsEtfSymbol,
  parseUsEtfCatalogFromSymbols,
} from '../../src/parseUsEtfRows.js';

describe('parseUsEtfRows', () => {
  it('buildUsEtfSymbol normalizes ticker.US', () => {
    assert.equal(buildUsEtfSymbol('spy'), 'SPY.US');
  });

  it('parseUsEtfCatalogFromSymbols keeps Type=ETF only', () => {
    const rows = parseUsEtfCatalogFromSymbols([
      { Code: 'SPY', Name: 'SPDR S&P 500', Type: 'ETF', Exchange: 'NYSE', Currency: 'USD' },
      { Code: 'AAPL', Name: 'Apple', Type: 'Common Stock', Exchange: 'NASDAQ', Currency: 'USD' },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].symbol, 'SPY.US');
    assert.equal(rows[0].eodhdType, 'ETF');
  });
});
