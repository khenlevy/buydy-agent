import { randomBytes } from "node:crypto";

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

export function newAgentConnectState() {
  return randomBytes(16).toString("hex");
}

export function agentConnectCallback(port) {
  return `http://127.0.0.1:${port}/api/agent-connect`;
}

export function buydyRegisterUrl(webOrigin, { callback, state }) {
  const origin = String(webOrigin || "https://app.buydy.co").replace(/\/+$/, "");
  const url = new URL("/register", `${origin}/`);
  url.searchParams.set("agentReturn", callback);
  url.searchParams.set("agentState", state);
  return url.toString();
}

/** The register page may post the token only from Buydy or a local dashboard. */
export function agentConnectOriginAllowed(origin) {
  const value = String(origin || "");
  if (value === "https://app.buydy.co") return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" && LOOPBACK.has(url.hostname);
  } catch {
    return false;
  }
}

export function agentConnectCors(origin) {
  if (!agentConnectOriginAllowed(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    Vary: "Origin",
  };
}
