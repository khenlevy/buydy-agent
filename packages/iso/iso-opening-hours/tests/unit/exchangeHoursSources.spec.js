import { describe, expect, it } from 'vitest';
import { getSymbolSessionStatus } from '../../src/index.js';

/** Local wall time → Date, for an IANA zone with a fixed offset in December. */
const at = (iso) => new Date(iso);
const open = (symbol, iso) => getSymbolSessionStatus(symbol, at(iso)).isOpen;

describe('exchange hours from each exchange schedule', () => {
  it('Tokyo closes at 15:30 (JPX since 2024-11-05), lunch 11:30-12:30', () => {
    // Thu 2026-12-10, Tokyo UTC+9
    expect(open('7203.TSE', '2026-12-10T06:15:00Z')).toBe(true); // 15:15
    expect(open('7203.TSE', '2026-12-10T06:29:00Z')).toBe(true); // 15:29
    expect(open('7203.TSE', '2026-12-10T06:30:00Z')).toBe(false); // 15:30
    expect(open('7203.TSE', '2026-12-10T02:45:00Z')).toBe(false); // 11:45 lunch
  });

  it('Shanghai and Shenzhen pause 11:30-13:00', () => {
    // Thu 2026-12-10, Shanghai UTC+8
    for (const s of ['600519.SHG', '000001.SHE']) {
      expect(open(s, '2026-12-10T03:29:00Z')).toBe(true); // 11:29
      expect(open(s, '2026-12-10T03:30:00Z')).toBe(false); // 11:30
      expect(open(s, '2026-12-10T04:59:00Z')).toBe(false); // 12:59
      expect(open(s, '2026-12-10T05:00:00Z')).toBe(true); // 13:00
      expect(open(s, '2026-12-10T07:00:00Z')).toBe(false); // 15:00
    }
  });

  it('Singapore pauses 12:00-13:00', () => {
    // Singapore UTC+8
    expect(open('D05.SG', '2026-12-10T03:59:00Z')).toBe(true); // 11:59
    expect(open('D05.SG', '2026-12-10T04:30:00Z')).toBe(false); // 12:30
    expect(open('D05.SG', '2026-12-10T05:00:00Z')).toBe(true); // 13:00
    expect(open('D05.SG', '2026-12-10T08:59:00Z')).toBe(true); // 16:59
  });

  it('Tel Aviv trades Monday-Friday, 10:00-17:35 and Friday to 13:50', () => {
    // Israel UTC+2 in December
    expect(open('TEVA.TA', '2026-12-10T07:59:00Z')).toBe(false); // Thu 09:59
    expect(open('TEVA.TA', '2026-12-10T08:00:00Z')).toBe(true); // Thu 10:00
    expect(open('TEVA.TA', '2026-12-10T15:30:00Z')).toBe(true); // Thu 17:30
    expect(open('TEVA.TA', '2026-12-10T15:35:00Z')).toBe(false); // Thu 17:35
    expect(open('TEVA.TA', '2026-12-11T11:45:00Z')).toBe(true); // Fri 13:45
    expect(open('TEVA.TA', '2026-12-11T11:50:00Z')).toBe(false); // Fri 13:50
    expect(open('TEVA.TA', '2026-12-13T09:00:00Z')).toBe(false); // Sun
  });

  it('Hong Kong keeps its 12:00-13:00 lunch and US hours are unchanged', () => {
    expect(open('0700.HK', '2026-12-10T04:30:00Z')).toBe(false); // 12:30 HKT
    expect(open('0700.HK', '2026-12-10T05:30:00Z')).toBe(true); // 13:30 HKT
    expect(open('AAPL.US', '2026-12-10T14:30:00Z')).toBe(true); // 09:30 ET
    expect(open('AAPL.US', '2026-12-10T21:00:00Z')).toBe(false); // 16:00 ET
  });
});
