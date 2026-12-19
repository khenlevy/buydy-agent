/**
 * The agent's one door to Mongo. Every agent store (journal, memory, research cases, paper
 * trades, fix ledger, opportunity index) opens the database here. The connection is
 * `@buydy/se-mongo`: no product models and no product index rules.
 */
import { getDatabase, getDatabaseIfConnected } from "@buydy/se-mongo";

/** @returns {Promise<import("mongodb").Db>} */
export function getAgentStateDb() {
  return getDatabase();
}

/**
 * The database only when this process is already connected; null otherwise. Lets a writer
 * (the fix ledger) skip Mongo in a fresh unit test instead of opening a 30s connection.
 * @returns {Promise<import("mongodb").Db|null>}
 */
export async function getAgentStateDbIfConnected() {
  return getDatabaseIfConnected();
}
