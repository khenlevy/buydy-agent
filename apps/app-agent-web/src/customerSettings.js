import fs from "node:fs";
import { agentEnvFilePath } from "@buydy/se-agent-profile";

const SECRET_KEY = /token|secret|password|passwd|key|auth|credential/i;

function hasUserinfo(value) {
  try {
    const url = new URL(value);
    return Boolean(url.username || url.password);
  } catch {
    return false;
  }
}

const ACCESS_TOKEN_KEY = "STOCKS_AGENT_ACCESS_TOKEN";

/**
 * Save the Buydy agent token into the customer `.env` and the running process.
 * The raw token is not logged.
 *
 * @param {string} token
 * @param {NodeJS.ProcessEnv} [env]
 */
export function saveCustomerAgentToken(token, env = process.env) {
  const value = String(token || "").trim();
  if (!value.startsWith("bdy_agt_") || value.length < 20) {
    throw new Error("Paste the agent token from Buydy. It starts with bdy_agt_.");
  }
  const file = agentEnvFilePath(".env", env);
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const line = `${ACCESS_TOKEN_KEY}=${value}`;
  const next = current.match(new RegExp(`^${ACCESS_TOKEN_KEY}=.*$`, "m"))
    ? current.replace(new RegExp(`^${ACCESS_TOKEN_KEY}=.*$`, "m"), line)
    : `${current.replace(/\s*$/, "")}\n${line}\n`;
  fs.writeFileSync(file, next.startsWith("\n") ? next.slice(1) : next, { mode: 0o600 });
  env[ACCESS_TOKEN_KEY] = value;
}

/** Active customer env with secrets and URL passwords replaced by `[set]`. */
export function maskedSettings(env = process.env) {
  const out = {};
  for (const [key, value] of Object.entries(env)) {
    if (!/^(AGENT_|STOCKS_|MONGO_|OLLAMA_|IBKR_|NODE_ENV)/.test(key)) continue;
    const text = String(value ?? "");
    const secret = SECRET_KEY.test(key) || hasUserinfo(text);
    out[key] = secret ? (text ? "[set]" : "") : text;
  }
  return out;
}
