import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { agentEnvFilePath } from "@buydy/se-agent-profile";
import { parseSimpleDotEnvFile } from "./ensureAgentSshTunnel.js";

const TOKEN_KEY = "STOCKS_AGENT_SERVICE_TOKEN";
const MIN_TOKEN_LENGTH = 32;

function tokenFromFile(filePath) {
  const value = String(parseSimpleDotEnvFile(filePath)[TOKEN_KEY] || "").trim();
  return value.length >= MIN_TOKEN_LENGTH ? value : "";
}

function upsertToken(filePath, token) {
  const raw = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const line = `${TOKEN_KEY}=${token}`;
  const lines = raw.length ? raw.split(/\r?\n/) : [];
  let found = false;
  const next = lines.map((row) => {
    if (!row.trim().startsWith(`${TOKEN_KEY}=`)) return row;
    found = true;
    return line;
  });
  if (!found) {
    if (next.length && next[next.length - 1] === "") next.pop();
    next.push(line);
  }
  while (next.length && next[next.length - 1] === "") next.pop();
  const text = `${next.join("\n")}\n`;
  if (text !== raw) fs.writeFileSync(filePath, text);
  return text !== raw;
}

/**
 * Keep one service token in `.env.dev` and `.env.production`.
 * Mint only when both files are empty. Copy when one side is missing.
 * When they differ, the production file wins so the client matches the API.
 * @param {{ devFile?: string, prodFile?: string }} [options]
 */
export function ensureAgentServiceToken(options = {}) {
  const devFile = options.devFile || agentEnvFilePath(".env.dev");
  const prodFile = options.prodFile || agentEnvFilePath(".env.production");
  const dev = tokenFromFile(devFile);
  const prod = tokenFromFile(prodFile);
  if (dev && prod && dev === prod) return { status: "present" };
  if (prod && dev !== prod) {
    upsertToken(devFile, prod);
    return { status: dev ? "synced-dev" : "copied-to-dev" };
  }
  if (dev && !prod) {
    upsertToken(prodFile, dev);
    return { status: "copied-to-prod" };
  }
  const minted = randomBytes(32).toString("base64url");
  upsertToken(devFile, minted);
  upsertToken(prodFile, minted);
  return { status: "minted" };
}
