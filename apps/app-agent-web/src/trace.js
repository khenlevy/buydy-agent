#!/usr/bin/env node
// `yarn agent:trace [--profile sim|paper|live]`: re-render one profile's trace. Default: live
// once its storage was split, else the legacy shared dir.
import { readFileSync } from "node:fs";
import path from "node:path";
import { AGENT_PROFILES, agentHome, resolveReadStorage } from "@buydy/se-agent-profile";
import { renderAgentTrace } from "./renderAgentTrace.js";

const i = process.argv.indexOf("--profile");
const { dir: logDir, profile } = resolveReadStorage(agentHome(), i >= 0 ? process.argv[i + 1] : "");
const tracePort = (profile ?? AGENT_PROFILES.live).tracePort;
const filePath = renderAgentTrace(logDir, { tracePort });
const textPath = path.join(logDir, "trace.txt");
process.stdout.write(`${readFileSync(textPath, "utf8")}\ntrace ${filePath}\n`);
