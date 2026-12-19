import { getAgentStateDbIfConnected } from "../store/agentStateDb.js";

/**
 * The ledger writes Mongo only when this process is already connected, or when
 * the caller passes `getDb`. A fresh unit test must not open a 30s connection.
 *
 * @param {Function} [getDb]
 */
export async function openLedgerDb(getDb) {
  if (typeof getDb === "function") return getDb();
  return getAgentStateDbIfConnected();
}
