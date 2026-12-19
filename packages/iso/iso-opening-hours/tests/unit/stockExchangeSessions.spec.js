import { describe, it, expect } from 'vitest';
import {
  getSymbolSessionStatus,
  lookupStockExchangeSession,
  parseExchangeFromSymbol,
  resolveSessionFromSymbol,
} from '../../src/index.js';

function at(isoUtc) {
  return new Date(isoUtc);
}

describe('stockExchangeSessions', () => {
  it('parses EODHD symbol suffix', () => {
    expect(parseExchangeFromSymbol('AAPL.US')).toBe('US');
    expect(parseExchangeFromSymbol('BP.LSE')).toBe('LSE');
  });

  it('resolves US session with holidays and 9:30 open', () => {
    const session = resolveSessionFromSymbol('AAPL.US');
    expect(session.open).toEqual({ hour: 9, minute: 30 });
    expect(session.holidays['2024-07-04']).toBeDefined();
  });

  it('is closed on US market holidays', () => {
    const status = getSymbolSessionStatus('AAPL.US', at('2024-01-15T15:00:00.000Z'));
    expect(status.isOpen).toBe(false);
    expect(status.holidayName).toMatch(/Martin Luther King/i);
  });

  it('maps LSE suffix to London session', () => {
    expect(lookupStockExchangeSession('LSE')?.timezone).toBe('Europe/London');
  });

  it('maps Hong Kong with lunch break', () => {
    const session = resolveSessionFromSymbol('0700.HK');
    expect(session.lunchBreak).toBeTruthy();
    expect(getSymbolSessionStatus('0700.HK', at('2024-01-16T04:30:00.000Z')).isOpen).toBe(
      false,
    );
  });
});
