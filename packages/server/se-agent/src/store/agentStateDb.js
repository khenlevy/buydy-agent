/**
 * The agent's one door to its state database. Owner boot installs a Mongo backend.
 * A client process never opens Mongo: journal, memory, and research cases go through HTTP.
 */
import { agentStateBackend } from "./agentStateBackend.js";

function missingDb() {
  const err = new Error("Agent state database is not available in this process.");
  err.code = "ERR_AGENT_STATE_DB";
  err.reason = "agent_state_db_missing";
  return err;
}

/** @returns {Promise<import("mongodb").Db>} */
export function getAgentStateDb() {
  const getDb = agentStateBackend()?.getDb;
  if (typeof getDb === "function") return getDb();
  return Promise.reject(missingDb());
}

/**
 * The database only when this process is already connected; null otherwise.
 * @returns {Promise<import("mongodb").Db|null>}
 */
export async function getAgentStateDbIfConnected() {
  const getDbIfConnected = agentStateBackend()?.getDbIfConnected;
  if (typeof getDbIfConnected === "function") return getDbIfConnected();
  return null;
}
