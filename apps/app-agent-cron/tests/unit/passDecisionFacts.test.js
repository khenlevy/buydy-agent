import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buyCaseGate } from '@buydy/se-agent';
import { passDecisionFacts } from '../../src/passDecisionFacts.js';

describe('passDecisionFacts', () => {
  it('files no absent row for a withheld stale upside', () => {
    const gate = buyCaseGate('AAA.US', {
      dcf: {
        status: 'OBSERVED',
        value: 1.2,
        quality: 'HIGH',
        sourceAsOf: '2026-11-01T00:00:00.000Z',
      },
      ValuationDCF_Upside: {
        status: 'OBSERVED',
        value: 1.2,
        sourceAsOf: '2026-11-01T00:00:00.000Z',
      },
    });
    assert.equal(gate.refuse, true);
    assert.equal(gate.withheld, true);
    assert.equal(gate.row, null);
    const facts = passDecisionFacts({
      barRefusals: [gate.row],
      toolCalls: [
        {
          name: 'get_company_deep_dive',
          ok: true,
          content: 'dcf_upside: 1.2\nDCF_CHECK: FAIL',
        },
      ],
    });
    const absentUpside = facts.collected.incoming.filter(
      (row) => row.kind === 'absent' && /upside|ValuationDCF/i.test(`${row.path} ${row.field}`),
    );
    assert.equal(absentUpside.length, 0);
  });

  it('files a blocks row when upside is under 50 percent', () => {
    const facts = passDecisionFacts({
      barRefusals: [
        {
          symbol: 'AAA.US',
          type: 'stock',
          dcfQuality: 'HIGH',
          upsidePct: 0.2,
          signs: {
            ValuationDCF_Upside: 0.2,
            CashROECurrent: 0.12,
            CfoToNetIncomeCurrent: 1.4,
            FCFConversionCurrent: 0.9,
          },
        },
      ],
    });
    const row = facts.collected.incoming.find((item) => item.symbol === 'AAA.US');
    assert.equal(row.kind, 'blocks');
    assert.equal(row.field, 'ValuationDCF_Upside');
    assert.match(row.path, /valuationDCF\.upsidePct|ValuationDCF_Upside/);
  });

  it('files OPEN_MARKET_THIN when a prepared batch kept zero names', () => {
    const facts = passDecisionFacts({
      preparedEntries: [{ exchange: 'XETRA', symbols: [] }],
    });
    const row = facts.collected.incoming.find((item) => item.reasonCode === 'OPEN_MARKET_THIN');
    assert.ok(row);
    assert.equal(row.path, 'screen.openMarket');
    assert.equal(row.symbol, 'XETRA');
  });

  it('keeps a refused close on research.close and off the metric paths', () => {
    const facts = passDecisionFacts({
      toolCalls: [
        {
          name: 'close_research_case',
          ok: false,
          error: 'BRIEFING_GAP missing peer percentile',
          arguments: { symbol: 'AAA.US', outcome: 'QUALIFIED' },
        },
      ],
    });
    const close = facts.collected.incoming.find((item) => item.path === 'research.close');
    assert.ok(close);
    assert.equal(close.symbol, 'AAA.US');
    assert.equal(close.reasonCode, 'BRIEFING_GAP');
    assert.equal(
      facts.collected.incoming.some((item) => String(item.path || '').startsWith('metrics.')),
      false,
    );
  });
});
