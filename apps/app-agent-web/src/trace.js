#!/usr/bin/env node
// `yarn agent:trace [--profile sim|paper|live]`: re-render one profile's trace. Default: live
// once its storage was split, else the legacy shared dir.
import { readFileSync } from "node:fs";
import path from "node:path";
import { agentHome, resolveReadStorage } from "@buydy/se-agent-profile";
import { renderAgentTrace } from "./renderAgentTrace.js";

const i = process.argv.indexOf("--profile");
const { dir: logDir } = resolveReadStorage(agentHome(), i >= 0 ? process.argv[i + 1] : "");
const filePath = renderAgentTrace(logDir);
const textPath = path.join(logDir, "trace.txt");
process.stdout.write(`${readFileSync(textPath, "utf8")}\ntrace ${filePath}\n`);
