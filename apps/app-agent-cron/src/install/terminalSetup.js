// Single job: finish setup in the installer's terminal window. It opens the Buydy sign-in, asks for
// the IBKR account number, and opens IBKR's own sign-in. The local agent page does the saving, so
// the token never passes through the terminal, and nobody but the user signs in to IBKR.
import readline from "node:readline/promises";
import { openCustomerUrl } from "../trayAdapter.mjs";

const POLL_MS = 2_000;
const START_TIMEOUT_MS = 5 * 60_000;
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;

const LATER = "You can finish this later: open the Buydy icon and choose Buydy Agent UI.";

/** Setup can ask questions only when a person is at the terminal. */
export function canAskInTerminal(stdin = process.stdin, stdout = process.stdout) {
  return stdin.isTTY === true && stdout.isTTY === true;
}

async function askInTerminal(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

function defaultDeps(port) {
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    say: (text) => process.stdout.write(`${text}\n`),
    ask: askInTerminal,
    open: openCustomerUrl,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    async get(route) {
      const res = await fetch(`${base}${route}`);
      if (!res.ok) throw new Error(`${route} answered ${res.status}`);
      return res.json();
    },
    async post(route, body) {
      const res = await fetch(`${base}${route}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return { ok: res.ok, body: await res.json() };
    },
  };
}

/** Poll until `check` is true. An unanswered request counts as "not yet": the agent may restart. */
async function waitFor(check, timeoutMs, deps) {
  const deadline = deps.now() + timeoutMs;
  for (;;) {
    try {
      if (await check()) return true;
    } catch {
      // The agent page is still starting, or is restarting after an update.
    }
    if (deps.now() >= deadline) return false;
    await deps.sleep(POLL_MS);
  }
}

async function connectBuydy(deps) {
  deps.say("\n1 of 3  Sign in to Buydy");
  const connected = async () => (await deps.get("/api/agent-connect")).needed === false;
  if (await waitFor(connected, 0, deps)) {
    deps.say("        Already connected.");
    return true;
  }
  const url = `${deps.base}/connect`;
  deps.say("        Your browser opens now. Sign in, or create a free account.");
  deps.say(`        If it does not open, go to ${url}`);
  deps.open(url);
  const ok = await waitFor(connected, SIGN_IN_TIMEOUT_MS, deps);
  deps.say(ok ? "        Connected to Buydy." : `        Not connected yet. ${LATER}`);
  return ok;
}

async function saveIbkrAccount(deps) {
  deps.say("\n2 of 3  Your IBKR account number");
  const { settings } = await deps.get("/api/settings");
  const saved = String(settings?.IBKR_ACCOUNT_ID || "").trim();
  if (saved) {
    deps.say(`        Already saved: ${saved}.`);
    return true;
  }
  deps.say("        It starts with U. IBKR shows it when you sign in to your account.");
  for (;;) {
    const account = await deps.ask(
      "        Type it and press Return (or just press Return to skip): "
    );
    if (!account) {
      deps.say(`        Skipped. ${LATER}`);
      return false;
    }
    const res = await deps.post("/api/settings/ibkr-account", { account });
    if (res.ok) {
      deps.say("        Saved.");
      return true;
    }
    deps.say(`        ${res.body?.error || "That number was not accepted."}`);
  }
}

async function connectIbkr(deps) {
  deps.say("\n3 of 3  Sign in to IBKR");
  let health = null;
  const gatewayUp = async () => {
    health = await deps.get("/api/health");
    return health.ibkrGateway === true;
  };
  if (!(await waitFor(gatewayUp, START_TIMEOUT_MS, deps))) {
    deps.say(
      "        IBKR's sign-in did not start. Choose Broker Login in the Buydy menu to try again."
    );
    return false;
  }
  if (health.ibkrLoggedIn) {
    deps.say("        Already signed in.");
    return true;
  }
  const { origin } = new URL(health.ibkrLoginUrl);
  deps.say("        IBKR's sign-in page opens in your browser. IBKR's own program shows it from");
  deps.say(`        this computer, so the address starts with ${origin}.`);
  deps.say(
    "        Your browser may show a warning. Continue only if the address starts that way."
  );
  deps.say("        Buydy never sees your IBKR password.");
  deps.say(
    "        Once you sign in, the agent can place real orders with the money in this account."
  );
  await deps.ask("        Press Return to open it: ");
  deps.open(health.ibkrLoginUrl);
  deps.say("        Waiting for you to sign in...");
  const signedIn = async () => (await deps.get("/api/health")).ibkrLoggedIn === true;
  const ok = await waitFor(signedIn, SIGN_IN_TIMEOUT_MS, deps);
  deps.say(
    ok
      ? "        Signed in to IBKR."
      : "        Not signed in yet. Choose Broker Login in the Buydy menu when you are ready."
  );
  return ok;
}

/**
 * A pause set earlier (the menu's Pause) outlives a new install. Say so, and start the agent only
 * when the person agrees: an install that says "running" over a paused agent misleads.
 */
async function startIfPaused(deps) {
  const control = await deps.get("/api/control");
  if (control.paused !== true) return true;
  deps.say("\n        Buydy Agent is paused, so it places no new trades.");
  const answer = await deps.ask("        Press Return to start it, or type n to keep it paused: ");
  if (/^n/i.test(answer)) {
    deps.say("        Kept paused. Choose Start in the Buydy menu when you are ready.");
    return false;
  }
  const res = await deps.post("/api/control", { action: "resume" });
  deps.say(
    res.ok ? "        Started." : "        It did not start. Choose Start in the Buydy menu."
  );
  return res.ok;
}

/**
 * Guide the three setup steps. A step left open does not stop the install: the agent page and the
 * Buydy menu offer the same actions later.
 *
 * @param {{ port: number, deps?: object }} options
 * @returns {Promise<{ buydy: boolean, account: boolean, ibkr: boolean, running: boolean }>}
 */
export async function runTerminalSetup({ port, deps: overrides = {} }) {
  const deps = { ...defaultDeps(port), ...overrides };
  const result = { buydy: false, account: false, ibkr: false };
  deps.say("\n==> Setting up. This takes three short steps.");
  const started = async () => Boolean(await deps.get("/api/health"));
  if (!(await waitFor(started, START_TIMEOUT_MS, deps))) {
    deps.say(`The agent is still starting. ${LATER}`);
    return result;
  }
  result.buydy = await connectBuydy(deps);
  result.account = await saveIbkrAccount(deps);
  if (result.account) result.ibkr = await connectIbkr(deps);
  const ready = result.buydy && result.account && result.ibkr;
  let running = false;
  if (ready) {
    try {
      running = await startIfPaused(deps);
    } catch {
      // The question was cut short (Ctrl-C) or the page is restarting: report what the agent says
      // now, and never "running" on a guess.
      running = await deps
        .get("/api/control")
        .then((control) => control.paused !== true)
        .catch(() => false);
    }
  }
  result.running = running;
  deps.say(
    !ready
      ? "\nBuydy Agent is installed. It starts trading only after all three steps are done."
      : running
        ? "\nAll done. Buydy Agent is running. Look for the Buydy icon in the menu bar or taskbar."
        : "\nBuydy Agent is installed and paused. Choose Start in the Buydy menu to trade."
  );
  return result;
}
