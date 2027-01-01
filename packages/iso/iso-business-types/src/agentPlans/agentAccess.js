// Single job: whether a user's Buydy Agent may place new orders, as one state every screen reads.
// The stocks API works it out; the agent, the agent page and the payment page only show it, so
// the three never disagree.
// - The free access lasts 3 calendar months from the day the agent first connects (not sign-up).
// - After that the agent works while the user pays: an active Stripe subscription.
// - A failed renewal payment (`past_due`) freezes it like an ended free period, with its own words.
// - An admin can make access unlimited. The owner's own agent is always open.

export const AGENT_FREE_ACCESS_MONTHS = 3;

export const AGENT_ACCESS_STATE = Object.freeze({
  OWNER: 'owner',
  UNLIMITED: 'unlimited',
  NOT_STARTED: 'not_started',
  ACTIVE: 'active',
  PAID: 'paid',
  PAST_DUE: 'past_due',
  ENDED: 'ended',
});

export const AGENT_ACCESS_STATES = Object.freeze(Object.values(AGENT_ACCESS_STATE));

/**
 * @typedef {{ startedAt?: Date|string|null, unlimited?: boolean, paid?: boolean, pastDue?: boolean }} AgentAccessGrant
 * @typedef {'owner'|'unlimited'|'not_started'|'active'|'paid'|'past_due'|'ended'} AgentAccessState
 */

/**
 * The same day `months` later in UTC. A day the later month does not have becomes its last day
 * (January 31 + 1 month = February 28).
 *
 * @param {Date} date
 * @param {number} months
 */
export function addUtcMonths(date, months) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/**
 * When the free months end. Null while the agent has never connected, and for unlimited access.
 *
 * @param {AgentAccessGrant} grant
 * @returns {Date|null}
 */
export function agentAccessEndsAt({ startedAt, unlimited } = {}) {
  if (unlimited === true || !startedAt) return null;
  return addUtcMonths(new Date(startedAt), AGENT_FREE_ACCESS_MONTHS);
}

/**
 * @param {AgentAccessGrant} grant
 * @param {Date} [now]
 * @returns {AgentAccessState}
 */
export function agentAccessState(grant = {}, now = new Date()) {
  if (grant.unlimited === true) return AGENT_ACCESS_STATE.UNLIMITED;
  if (!grant.startedAt) return AGENT_ACCESS_STATE.NOT_STARTED;
  const ends = agentAccessEndsAt(grant);
  if (ends && ends.getTime() > now.getTime()) return AGENT_ACCESS_STATE.ACTIVE;
  if (grant.paid === true) return AGENT_ACCESS_STATE.PAID;
  return grant.pastDue === true ? AGENT_ACCESS_STATE.PAST_DUE : AGENT_ACCESS_STATE.ENDED;
}

/** False when the agent places no new orders: the free months ended unpaid, or a payment failed. */
export function agentAccessIsOpen(state) {
  return state !== AGENT_ACCESS_STATE.ENDED && state !== AGENT_ACCESS_STATE.PAST_DUE;
}

/** True when the customer can fix a frozen agent by paying (a plan) or by updating their card. */
export const agentAccessNeedsPayment = (state) => !agentAccessIsOpen(state);
