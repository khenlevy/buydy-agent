import fs from "node:fs";
import path from "node:path";
import { buyRefusalRecord, agentTraderLogDir } from "@buydy/se-agent";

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
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, FILE_NAME), `${JSON.stringify(row)}\n`, "utf8");
  return row;
}
