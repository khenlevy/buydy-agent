import { createApiStateClient } from "../providers/createApiStateClient.js";
import { installAgentStateBackend } from "./agentStateBackend.js";

/**
 * Client start: journal, memory, and research cases go to the stocks API.
 * @param {{ baseUrl: string, headers?: Record<string, string> | (() => Record<string, string>), fetchFn?: typeof fetch }} options
 */
export function installHttpAgentState(options) {
  const client = createApiStateClient(options);
  return installAgentStateBackend(client);
}
