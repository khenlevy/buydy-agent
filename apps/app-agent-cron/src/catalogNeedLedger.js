import path from "node:path";
import { readAcceptedAutohealTopics } from "@buydy/se-agent";

/**
 * Topics Autoheal has accepted or verified. A missing ledger is an empty set.
 */
export function readAcceptedCatalogTopics() {
  return readAcceptedAutohealTopics(path.resolve(process.cwd(), "logs/auto-heal/ledger.json"));
}
