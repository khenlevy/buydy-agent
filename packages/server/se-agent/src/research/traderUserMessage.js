export const TRADER_PLAYBOOK_PREFIX =
  "PLAYBOOK: continuous-paper-loop. Find one stock or ETF with stored Buydy signs. Code places the order.";

function section(value) {
  return value == null ? "" : String(value).trim();
}

/**
 * Trader user message, static prefix first.
 * Sections 1–3 are the cache prefix. The duel joins that prefix only when it is present.
 *
 * @param {{
 *   playbook?: string,
 *   policyBlock?: string,
 *   dossierBlock?: string,
 *   caseBaseline?: string,
 *   duelSummary?: string,
 *   bookAndClock?: string,
 *   workingMemory?: string,
 * }} input
 */
export function assembleTraderUserMessage(input = {}) {
  const playbook = section(input.playbook == null ? TRADER_PLAYBOOK_PREFIX : input.playbook);
  const policy = section(input.policyBlock);
  const dossier = section(input.dossierBlock);
  const baseline = section(input.caseBaseline);
  const duel = section(input.duelSummary);
  const book = section(input.bookAndClock);
  const memory = section(input.workingMemory);
  const head = [playbook, policy, dossier, baseline].filter(Boolean);
  const prefix = duel ? [...head, duel].join("\n\n") : head.join("\n\n");
  const text = [prefix, book, memory].filter(Boolean).join("\n\n");
  return { text, prefix };
}
