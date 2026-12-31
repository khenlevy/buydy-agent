// Single job: the folder for IBKR state that must outlive a release (safety holds, the share-to-symbol
// memory, the self-heal log) when no profile folder is set. An installed agent keeps it in its data
// home. Its code folder is replaced by every update, so state written there is lost.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function defaultIbkrStateDir(env = process.env) {
  const home = String(env.BUYDY_AGENT_HOME || "").trim();
  if (home) return path.join(home, "logs", "agent-trader");
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    if (
      fs.existsSync(path.join(dir, "package.json")) &&
      fs.existsSync(path.join(dir, "packages"))
    ) {
      return path.join(dir, "logs", "agent-trader");
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}
