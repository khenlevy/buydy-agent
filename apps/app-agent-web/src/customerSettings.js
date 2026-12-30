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
const IBKR_ACCOUNT_KEY = "IBKR_ACCOUNT_ID";

/**
 * Set one key in the customer `.env` (owner-only file mode) and in the running process. The value
 * is never logged.
 */
function saveCustomerEnvValue(key, value, env) {
  const file = agentEnvFilePath(".env", env);
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${key}=.*$`, "m");
  const next = pattern.test(current)
    ? current.replace(pattern, line)
    : `${current.replace(/\s*$/, "")}\n${line}\n`;
  fs.writeFileSync(file, next.startsWith("\n") ? next.slice(1) : next, { mode: 0o600 });
  env[key] = value;
}

/**
 * Save the Buydy agent token into the customer `.env` and the running process.
 *
 * @param {string} token
 * @param {NodeJS.ProcessEnv} [env]
 */
export function saveCustomerAgentToken(token, env = process.env) {
  const value = String(token || "").trim();
  if (!value.startsWith("bdy_agt_") || value.length < 20) {
    throw new Error("Paste the agent token from Buydy. It starts with bdy_agt_.");
  }
  saveCustomerEnvValue(ACCESS_TOKEN_KEY, value, env);
}

/**
 * Save the IBKR live account. A paper account (DU, DF) is refused here, as the live gate would.
 *
 * @param {string} account
 * @param {NodeJS.ProcessEnv} [env]
 */
export function saveCustomerIbkrAccount(account, env = process.env) {
  const value = String(account || "")
    .trim()
    .toUpperCase();
  if (/^D[UF]/.test(value)) {
    throw new Error("That is a paper account. Enter your IBKR live account; it starts with U.");
  }
  if (!/^U\d{5,10}$/.test(value)) {
    throw new Error("Enter your IBKR live account: U followed by its digits, as IBKR shows it.");
  }
  saveCustomerEnvValue(IBKR_ACCOUNT_KEY, value, env);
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
