import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_ACCESS_STATE,
  addUtcMonths,
  agentAccessIsOpen,
  agentAccessState,
} from '../../src/agentPlans/index.js';

const NOW = new Date('2027-05-01T00:00:00Z');

test('free for 3 months from the first connection, then paid, past due or ended', () => {
  const recent = { startedAt: new Date('2027-03-01T00:00:00Z') };
  const old = { startedAt: new Date('2027-01-01T00:00:00Z') };
  assert.equal(agentAccessState({}, NOW), AGENT_ACCESS_STATE.NOT_STARTED);
  assert.equal(agentAccessState(recent, NOW), AGENT_ACCESS_STATE.ACTIVE);
  assert.equal(agentAccessState({ ...old, paid: true }, NOW), AGENT_ACCESS_STATE.PAID);
  assert.equal(agentAccessState({ ...old, pastDue: true }, NOW), AGENT_ACCESS_STATE.PAST_DUE);
  assert.equal(agentAccessState(old, NOW), AGENT_ACCESS_STATE.ENDED);
  assert.equal(agentAccessState({ ...old, unlimited: true }, NOW), AGENT_ACCESS_STATE.UNLIMITED);
});

test('a failed payment freezes the agent like an ended free period', () => {
  assert.equal(agentAccessIsOpen(AGENT_ACCESS_STATE.PAST_DUE), false);
  assert.equal(agentAccessIsOpen(AGENT_ACCESS_STATE.ENDED), false);
  assert.equal(agentAccessIsOpen(AGENT_ACCESS_STATE.PAID), true);
  assert.equal(agentAccessIsOpen(AGENT_ACCESS_STATE.OWNER), true);
});

test('a month later keeps the day, or the month end', () => {
  assert.equal(addUtcMonths(new Date('2027-01-31T00:00:00Z'), 1).toISOString().slice(0, 10), '2027-02-28');
});
