// Shared words for agent billing: where a billed month stands, and what the daily billing check
// found and did. The API, the stocks cron, the prod monitor and the admin views all read these,
// so a log line, an alarm and a screen always use the same code.

/** Stripe subscription metadata `purpose` for a subscription that pays for the agent. */
export const CHECKOUT_PURPOSE_AGENT_ACCESS = 'agent_access';

/** Where a billed month stands on the ledger. `pending`: written before Stripe was told. */
export const AGENT_BILLING_STATUS = Object.freeze({
  PENDING: 'pending',
  ADDED: 'added',
  NOTHING_TO_CHARGE: 'nothing_to_charge',
  PAID: 'paid',
  PAYMENT_FAILED: 'payment_failed',
  /** The whole charge was refunded. A partial refund keeps `paid` and records `refundedCents`. */
  REFUNDED: 'refunded',
  /** The customer's bank opened a dispute (chargeback) on the charge. */
  DISPUTED: 'disputed',
  /** The dispute closed in the customer's favor: the money went back to them. */
  DISPUTE_LOST: 'dispute_lost',
});

/**
 * What the daily billing check (`reconcileAgentBilling`) found. Each is a `reason` on its log
 * line and a count on its summary.
 */
export const AGENT_BILLING_CHECK = Object.freeze({
  /** A renewal's draft invoice had no month on it yet; the month was added before the charge. */
  MISSED_ADDED_TO_DRAFT: 'invoice_missed_added_to_draft',
  /** A renewal invoice was charged without the month; the month got its own invoice. */
  MISSED_BILLED_LATE: 'invoice_missed_billed_late',
  /** A month stuck at `pending` was sent to Stripe again with the same keys. */
  PENDING_RETRIED: 'pending_retried',
  /** A month stuck at `pending` was already on its Stripe invoice; only the ledger was behind. */
  PENDING_FOUND_IN_STRIPE: 'pending_found_in_stripe',
  /** A month's paid or failed status was copied from Stripe. */
  STATUS_SYNCED: 'status_synced',
  /** A month was not billed because the agent sent no results for it. */
  RESULTS_MISSING: 'results_missing',
  /** An agent subscription with no valid plan on it. Never guessed; a person decides. */
  PLAN_MISSING: 'plan_missing',
  /** One step of the check failed; the rest went on. */
  STEP_FAILED: 'check_step_failed',
});

/** Billing check codes that need a person, not just a count. */
export const AGENT_BILLING_CHECK_ALARMS = Object.freeze([
  AGENT_BILLING_CHECK.MISSED_BILLED_LATE,
  AGENT_BILLING_CHECK.PLAN_MISSING,
  AGENT_BILLING_CHECK.STEP_FAILED,
]);
