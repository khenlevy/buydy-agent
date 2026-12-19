import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createBrokerSession,
  openBrokerSession,
  verdictFromBybit,
  verdictFromGateway,
} from '../../src/brokerSession.js';
import { createResolveLiveCanTrade } from '../../src/resolveLiveCanTrade.js';

describe('broker session', () => {
  it('trusts the gateway verdict and ignores a later tickle shape', () => {
    assert.deepEqual(
      verdictFromGateway({
        readyForBot: true,
        tickleStatus: 200,
        competing: false,
        reason: 'ok',
      }),
      { ready: true, reason: 'ok' },
    );
    assert.deepEqual(
      verdictFromGateway({
        readyForBot: true,
        tickleStatus: 401,
        reason: 'tickle_401',
      }),
      { ready: false, reason: 'tickle_401' },
    );
    assert.equal(verdictFromGateway(null).ready, false);
  });

  it('judges Bybit through the same check', () => {
    assert.equal(
      verdictFromBybit({ authenticated: true, connected: true }).ready,
      true,
    );
    assert.equal(verdictFromBybit(null).ready, false);
    assert.equal(verdictFromBybit(null).reason, 'bybit_down');
  });

  it('does not tickle again after maintain says the session is down', async () => {
    let tickles = 0;
    const session = createBrokerSession({ ready: false, reason: 'down', broker: 'ibkr' });
    const resolveLiveCanTrade = createResolveLiveCanTrade({
      env: {},
      broker: {
        tickleSession: async () => {
          tickles += 1;
          return { iserver: { authStatus: { authenticated: true, connected: true, competing: false } } };
        },
        getSafetyStatus: () => null,
      },
      brokerIsIbkr: true,
      allowOrderPlacement: true,
      probeCooldownMs: 0,
      session,
      maintain: async () => ({ readyForBot: false, tickleStatus: 401, reason: 'tickle_401' }),
    });
    const first = await resolveLiveCanTrade();
    assert.equal(first, false);
    assert.equal(tickles, 0);
    assert.equal(session.ready, false);
    assert.equal(session.reason, 'tickle_401');
  });

  it('opens an IBKR session from one maintain call', async () => {
    let maintains = 0;
    const session = await openBrokerSession({
      broker: { tickleSession: async () => { throw new Error('tickle'); } },
      brokerKind: 'ibkr-paper',
      env: {},
      logger: { business() {} },
      maintain: async () => {
        maintains += 1;
        return { readyForBot: true, tickleStatus: 200, competing: false, reason: 'ok' };
      },
    });
    assert.equal(maintains, 1);
    assert.equal(session.ready, true);
    assert.equal(session.broker, 'ibkr');
    assert.equal(session.reason, 'ok');
  });
});
