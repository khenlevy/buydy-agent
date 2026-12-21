import path from "node:path";
import { appendJsonl, buyRefusalRecord, agentTraderLogDir } from "@buydy/se-agent";

const FILE_NAME = "buy-refusals.jsonl";

const refusalDir = agentTraderLogDir;

/**
 * Append one refused buy. Placed buys are not written.
 *
 * @param {object} result
 */
export function appendBuyRefusal(result) {
  if (!result?.symbol || result.placed === true) return null;
  const row = buyRefusalRecord(result);
  const dir = refusalDir();
  appendJsonl(path.join(dir, FILE_NAME), row);
  return row;
}
