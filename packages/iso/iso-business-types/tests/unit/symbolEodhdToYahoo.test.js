import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { symbolToYahoo } from '../../src/symbolEodhdToYahoo.js';

describe('symbolToYahoo', () => {
  it('maps Johannesburg EODHD suffix to Yahoo .JO', () => {
    assert.equal(symbolToYahoo('FTB.JSE'), 'FTB.JO');
    assert.equal(symbolToYahoo('YRK.JSE'), 'YRK.JO');
  });

  it('maps India NSE/BSE', () => {
    assert.equal(symbolToYahoo('ACE.NSE'), 'ACE.NS');
    assert.equal(symbolToYahoo('FOO.BSE'), 'FOO.BO');
  });

  it('strips .US', () => {
    assert.equal(symbolToYahoo('AAPL.US'), 'AAPL');
  });

  it('returns unchanged when exchange is not mapped', () => {
    assert.equal(symbolToYahoo('NRC.OL'), 'NRC.OL');
  });
});

describe('symbolToYahoo Cboe Canada', () => {
  it('maps NEO listings to Yahoo .NE', () => {
    assert.equal(symbolToYahoo('ZSP.NEO'), 'ZSP.NE');
  });
});
