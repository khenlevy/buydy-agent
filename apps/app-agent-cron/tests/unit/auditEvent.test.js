import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  caseOutcome,
  pickAuditFields,
  projectBuyAudit,
  projectToolAudit,
} from '../../src/audit/auditEvent.js';

describe('audit event', () => {
  it('drops the prompt and the tunnel from the start line', () => {
    const picked = pickAuditFields('cycle_start', {
      prompt: 'the whole model prompt',
      sshTunnel: { listening: true },
      securityPosture: { inbound: 0 },
      brokerKind: 'ibkr-paper',
      ibkrReady: true,
      haltActive: false,
    });
    assert.equal(picked.prompt, undefined);
    assert.equal(picked.sshTunnel, undefined);
    assert.equal(picked.brokerKind, 'ibkr-paper');
    assert.equal(picked.ibkrReady, true);
  });

  it('projects a tool and an order with the same symbol and quantity', () => {
    const tool = projectToolAudit({
      name: 'place_limit_order',
      ok: true,
      arguments: { symbol: 'HAL.AS', qty: 265, price: 188.2, side: 'BUY' },
    });
    assert.equal(tool.arguments.buydySymbol, 'HAL.AS');
    assert.equal(tool.arguments.quantity, 265);
    assert.equal(tool.arguments.limitPrice, 188.2);
    const buy = projectBuyAudit({
      symbol: 'HAL.AS',
      placed: true,
      session: { exchange: 'AS', isOpen: true },
    });
    assert.equal(buy.symbol, tool.arguments.buydySymbol);
    assert.equal(buy.marketOpen, true);
  });

  it('retains the lot refusal details in the written buy event', () => {
    const unknown = pickAuditFields('open_market_buy', projectBuyAudit({
      reason: 'lot_size_unknown',
      reasons: ['ibkr_lot_rules_unavailable'],
    }));
    assert.deepEqual(unknown.reasons, ['ibkr_lot_rules_unavailable']);

    const belowMinimum = pickAuditFields('open_market_buy', projectBuyAudit({
      reason: 'EXCEEDS_LOT_BUDGET',
      reasons: ['skip_below_broker_minimum'],
      requestedShares: 90,
      lotSize: 100,
      minSize: 200,
    }));
    assert.equal(belowMinimum.requestedShares, 90);
    assert.equal(belowMinimum.lotSize, 100);
    assert.equal(belowMinimum.minSize, 200);
  });

  it('reads the case once for the done line and the policy line', () => {
    const outcome = caseOutcome({
      researchClose: {
        symbol: 'AAA.US',
        status: 'DEFERRED',
        reason: 'missing filing',
        nextSymbol: 'BBB.US',
        nextEligibleAt: '2026-11-19T00:00:00.000Z',
      },
    });
    assert.equal(outcome.caseSymbol, 'AAA.US');
    assert.equal(outcome.caseStatus, 'DEFERRED');
    assert.equal(outcome.nextSymbol, 'BBB.US');
    assert.equal(pickAuditFields('policy', { ...outcome, book: { positions: [] } }).book, undefined);
    assert.equal(pickAuditFields('cycle', outcome).nextSymbol, 'BBB.US');
  });

  it('keeps a live shock, an index load, and a persist error', () => {
    assert.deepEqual(
      pickAuditFields('live_shock', { skipped: 'cadence', promoted: 1, book: [] }),
      { skipped: 'cadence', promoted: 1 },
    );
    assert.equal(pickAuditFields('index_load', { ok: false, count: 0, error: 'down' }).error, 'down');
    assert.equal(pickAuditFields('persist', { error: 'write failed', stack: 'no' }).stack, undefined);
  });
});
