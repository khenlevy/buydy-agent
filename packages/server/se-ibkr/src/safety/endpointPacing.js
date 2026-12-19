/**
 * Endpoint pacing table, checked top-down. Each entry matches a normalised path
 * (query stripped, trimmed, lower-cased) and yields its bucket + minimum interval,
 * with safety margin above IBKR's official Pacing Limitations table.
 */
const ENDPOINT_PACING_RULES = [
  {
    match: (p) => p === "/iserver/account/orders" || p === "/iserver/orders",
    bucket: () => "iserver:orders:list",
    minIntervalMs: 5_500,
  },
  {
    match: (p) => p === "/iserver/account/trades" || p === "/iserver/trades",
    bucket: () => "iserver:trades",
    minIntervalMs: 5_500,
  },
  {
    match: (p) => p === "/iserver/account/pnl/partitioned",
    bucket: () => "iserver:pnl",
    minIntervalMs: 5_500,
  },
  {
    match: (p) => p === "/portfolio/accounts" || p === "/portfolio/subaccounts",
    bucket: (p) => `portfolio:${p.slice(1)}`,
    minIntervalMs: 5_500,
  },
  {
    match: (p) => p === "/tickle",
    bucket: () => "session:tickle",
    minIntervalMs: 10_000,
  },
  {
    match: (p) => p === "/sso/validate" || p === "/portal/sso/validate",
    bucket: () => "session:sso_validate",
    minIntervalMs: 65_000,
  },
  {
    match: (p) => p.startsWith("/iserver/marketdata/history"),
    bucket: () => "iserver:md:history",
    minIntervalMs: 1_500,
  },
  {
    match: (p) => p === "/iserver/scanner/params",
    bucket: () => "iserver:scanner:params",
    minIntervalMs: 930_000,
  },
  {
    match: (p) => p.startsWith("/pa/"),
    bucket: (p) => `pa:${p}`,
    minIntervalMs: 930_000,
  },
  {
    match: (p) => p === "/iserver/scanner/run" || p.startsWith("/fyi/"),
    bucket: (p) => `1rps:${p}`,
    minIntervalMs: 1_200,
  },
];

/**
 * Maps an IBKR Web API path (`/iserver/account/orders`, `/tickle`, etc.) to its
 * endpoint-specific bucket key and minimum interval in milliseconds, with safety margin
 * above IBKR's official Pacing Limitations table.
 *
 * @param {string} apiPath
 * @returns {{ bucket: string, minIntervalMs: number }}
 */
export function resolveIbkrEndpointPacingRule(apiPath) {
  const clean = String(apiPath || "")
    .split("?")[0]
    .trim()
    .toLowerCase();
  const rule = ENDPOINT_PACING_RULES.find((entry) => entry.match(clean));
  if (rule) return { bucket: rule.bucket(clean), minIntervalMs: rule.minIntervalMs };
  return { bucket: `general:${clean}`, minIntervalMs: 0 };
}
