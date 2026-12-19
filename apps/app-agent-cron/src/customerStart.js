#!/usr/bin/env node
import { agentEnvFilePath } from "@buydy/se-agent-profile";
import { assertCustomerPreflight } from "./customerPreflight.js";
import { parseSimpleDotEnvFile } from "./security/ensureAgentSshTunnel.js";

const fileEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env"));
for (const [key, value] of Object.entries(fileEnv)) {
  if (!process.env[key]) process.env[key] = value;
}
process.env.AGENT_DEPLOY_MODE = "customer";
process.env.AGENT_PROFILE = process.env.AGENT_PROFILE || "paper";
process.env.NODE_ENV = process.env.NODE_ENV || "development";

try {
  await assertCustomerPreflight(process.env);
} catch (err) {
  process.stderr.write(`${err?.message || err}\n`);
  process.exit(1);
}

if (!process.argv.includes("--dev") && !process.argv.includes("--start-timers")) {
  process.argv.push("--dev");
}

await import("./release.js");
