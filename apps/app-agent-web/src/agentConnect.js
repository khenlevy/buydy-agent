import { randomBytes } from "node:crypto";

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);
const CONNECTED_CLOSE_SECONDS = 4;

export function newAgentConnectState() {
  return randomBytes(16).toString("hex");
}

export function agentConnectCallback(port) {
  return `http://127.0.0.1:${port}/api/agent-connect`;
}

/**
 * Where Buydy sends the browser after sign-in. The token arrives after `#`, which a browser never
 * sends over the network; this page saves it and clears the address. A plain page visit works in
 * every browser, while Safari blocks, and Chrome asks about, a request from Buydy to this computer.
 * After a sign-in the tab closes by itself. A browser may refuse to close a tab it did not open from
 * a script; then the tab shows the agent page instead.
 */
export function renderAgentConnected() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Buydy agent</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d14;color:#e6ebf5;font:18px/1.5 system-ui,sans-serif;text-align:center}p{color:#aab4c5;margin:8px 24px}</style></head>
<body><main><h1 id="title">Connecting to Buydy</h1><p id="text">One moment.</p></main>
<script>
const params = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, "", "/connected");
const show = (title, text) => {
  document.getElementById("title").textContent = title;
  document.getElementById("text").textContent = text;
};
fetch("/api/agent-connect", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ state: params.get("state"), token: params.get("token") }),
}).then((res) => {
  if (!res.ok) throw new Error("refused");
  let left = ${CONNECTED_CLOSE_SECONDS};
  const tick = () => {
    if (left > 0) {
      show("Connected to Buydy", "This window closes in " + left + (left === 1 ? " second." : " seconds."));
      left -= 1;
      setTimeout(tick, 1000);
      return;
    }
    show("Connected to Buydy", "You can close this window.");
    window.close();
    setTimeout(() => location.replace("/"), 500);
  };
  tick();
}).catch(() => show("Not connected", "Choose Buydy Login in the Buydy menu to try again."));
</script></body></html>`;
}

export function buydyRegisterUrl(webOrigin, { callback, state }) {
  const origin = String(webOrigin || "https://app.buydy.co").replace(/\/+$/, "");
  const url = new URL("/register", `${origin}/`);
  url.searchParams.set("agentReturn", callback);
  url.searchParams.set("agentState", state);
  return url.toString();
}

/** The Buydy page that shows the user's agent access and takes the payment that resumes it. */
export function buydyAgentAccessUrl(webOrigin) {
  const origin = String(webOrigin || "https://app.buydy.co").replace(/\/+$/, "");
  // `from=agent` tells the payment page (and its analytics) the visit came from the agent.
  return `${origin}/agent-token?from=agent`;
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
