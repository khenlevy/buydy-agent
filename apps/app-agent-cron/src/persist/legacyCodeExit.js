/**
 * A code SELL written before `exitOrderAt` existed: `invalidated`, side SELL, never closed and
 * no exit stamp. While the shares are still held it is the agent's position (ALD.AU and
 * BANDHANBNK.NSE read as external on 2026-12-09 and lost their stop checks).
 *
 * @param {object|null} row journal thesis row
 */
export function isLegacyCodeExit(row) {
  const payload = row?.payload || {};
  return (
    payload.status === "invalidated" &&
    String(payload.side || row?.side || "").toUpperCase() === "SELL" &&
    !payload.closedAt &&
    !payload.exitOrderAt
  );
}
