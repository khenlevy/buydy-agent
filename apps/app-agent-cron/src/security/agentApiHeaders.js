/**
 * Headers for every stocks API call the local agent makes.
 * The service token is the maintained credential. A user bearer is only a fallback.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function agentApiHeaders(env = process.env) {
  const headers = {};
  const token = String(
    env.STOCKS_AGENT_ACCESS_TOKEN || env.STOCKS_AGENT_SERVICE_TOKEN || env.STOCKS_AGENT_BEARER || ""
  ).trim();
  if (token) headers.authorization = `Bearer ${token}`;
  if (env.STOCKS_AGENT_COOKIE) headers.cookie = env.STOCKS_AGENT_COOKIE;
  return headers;
}
