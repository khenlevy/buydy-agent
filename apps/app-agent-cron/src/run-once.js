/* eslint-env node */
import logger from "@buydy/se-logger";
import { hydrateAgentConfigEnv } from "./security/ensureAgentSshTunnel.js";
import { runTraderCycle } from "./runTraderCycle.js";

hydrateAgentConfigEnv(process.env);

async function main() {
  const result = await runTraderCycle();
  process.stdout.write(`\n${result.answer}\n`);
  process.stderr.write(
    `\n[app-agent-cron | provider=${result.provider} model=${result.model} broker=${result.brokerKind} | audit=${result.auditFile}]\n`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    logger.business("app-agent-cron run-once fatal", {
      error: err?.message ?? String(err),
    });
    process.exit(1);
  });
