import { execFileSync } from "node:child_process";
import { IBKR_DEFAULT_GATEWAY_URL } from "../config.js";
import { logIbkrSelfHealStep } from "../ibkrSelfHealLog.js";
import { buildIbkrGatewayLoginUrl } from "./gatewayConfig.js";

const IBKR_LOGIN_TAB_HOST = "localhost:5055";
const LOGIN_TAB_FOCUS_RETRY_MS = 6 * 60 * 60 * 1000;
const TAB_DECISION_RACE_MS = 15_000;
let lastLoginTabFocusAt = 0;
let lastLoginTabFocusResult = "unknown";
let lastTabDecisionAt = 0;
let lastTabDecisionReason = null;

/** Trigger words (exact) or tickle statuses that map to each intended tab reason, checked in order. */
const TAB_REASON_RULES = [
  {
    reason: "explicit_relogin",
    matches: ({ trigger }) => trigger === "explicit_relogin" || trigger === "yarn_ibkr_login",
  },
  {
    reason: "session_expiry",
    matches: ({ trigger }) => trigger.includes("expir"),
  },
  {
    reason: "tickle_failure",
    matches: ({ trigger, tickleStatus }) =>
      tickleStatus === 401 ||
      tickleStatus === 403 ||
      ["tickle_401", "tickle_failure", "sso_dead", "sso_requires_browser"].includes(trigger),
  },
  {
    reason: "safety_guard",
    matches: ({ trigger }) =>
      ["competing", "rate_limited", "rate_limited_penalty_box", "safety_guard"].includes(trigger),
  },
];

/**
 * Label a gateway-tab decision. Does not decide whether the tab opens.
 * A second decision inside 15s is a race; the original label stays on `intendedReason`.
 *
 * @param {{ trigger?: string, reason?: string, tickleStatus?: number|null }} [input]
 */
export function decideGatewayTabOpen(input = {}) {
  const trigger = String(input.trigger || input.reason || "")
    .trim()
    .toLowerCase();
  const tickleStatus = Number(input.tickleStatus);
  const rule = TAB_REASON_RULES.find((entry) => entry.matches({ trigger, tickleStatus }));
  const intendedReason = rule ? rule.reason : "unspecified";
  const now = Date.now();
  const sinceLastMs = lastTabDecisionAt > 0 ? now - lastTabDecisionAt : null;
  const race = sinceLastMs != null && sinceLastMs < TAB_DECISION_RACE_MS;
  return {
    reason: race ? "race" : intendedReason,
    intendedReason,
    sinceLastMs,
    priorReason: lastTabDecisionReason,
    trigger: trigger || null,
    tickleStatus: Number.isFinite(tickleStatus) ? tickleStatus : null,
  };
}

function recordGatewayTabDecision(decision, extra = {}) {
  lastTabDecisionAt = Date.now();
  lastTabDecisionReason = decision.reason;
  logIbkrSelfHealStep("gateway_tab_decision", { ...decision, ...extra });
}

const FOCUS_LOGIN_TAB_APPLESCRIPT = [
  "on run argv",
  "  set targetHost to item 1 of argv",
  '  if application "Google Chrome" is not running then return "missing"',
  '  tell application "Google Chrome"',
  "    set windowCount to count of windows",
  "    repeat with w from 1 to windowCount",
  "      set tabCount to count of tabs of window w",
  "      repeat with t from 1 to tabCount",
  "        try",
  "          set tabUrl to URL of tab t of window w",
  "          if tabUrl contains targetHost then",
  "            set active tab index of window w to t",
  "            set index of window w to 1",
  "            activate",
  '            return "reused"',
  "          end if",
  "        end try",
  "      end repeat",
  "    end repeat",
  "  end tell",
  '  return "missing"',
  "end run",
].join("\n");

/** Focus a Chrome tab already on the gateway. Does not create a tab. */
function focusExistingIbkrLoginTab() {
  const now = Date.now();
  if (
    lastLoginTabFocusResult !== "reused" &&
    now - lastLoginTabFocusAt < LOGIN_TAB_FOCUS_RETRY_MS
  ) {
    return lastLoginTabFocusResult;
  }
  try {
    const out = execFileSync(
      "osascript",
      ["-e", FOCUS_LOGIN_TAB_APPLESCRIPT, IBKR_LOGIN_TAB_HOST],
      {
        encoding: "utf8",
        timeout: 2000,
        stdio: ["ignore", "pipe", "ignore"],
      }
    ).trim();
    lastLoginTabFocusAt = Date.now();
    lastLoginTabFocusResult = out === "reused" || out === "missing" ? out : "unknown";
    return lastLoginTabFocusResult;
  } catch {
    // osascript unavailable or Chrome automation denied: report "unknown", never open a tab.
    lastLoginTabFocusAt = Date.now();
    lastLoginTabFocusResult = "unknown";
    return "unknown";
  }
}

/**
 * A 401 or a dead SSO cannot be logged in from the existing tab. Open a new one.
 * A healthy tickle keeps the current tab.
 *
 * @param {{ freshTab?: boolean, tickleStatus?: number|null, trigger?: string, reason?: string }} [options]
 */
export function shouldOpenFreshGatewayTab(options = {}) {
  if (options.freshTab === true) return true;
  const status = Number(options.tickleStatus);
  if (status === 401 || status === 403) return true;
  const trigger = `${options.trigger || ""} ${options.reason || ""}`.toLowerCase();
  return /tickle_401|sso_dead|session_lost|logged.?out/.test(trigger);
}

/**
 * Reuse an existing gateway login tab. On a 401, open a new tab instead.
 * Never submits credentials.
 *
 * @param {string} [gatewayUrl]
 * @param {{ allowCreate?: boolean, freshTab?: boolean, trigger?: string, reason?: string, tickleStatus?: number|null }} [options]
 * @returns {{ opened: boolean, reused: boolean, loginUrl: string, hint?: string, reason?: string, tabReason?: string }}
 */
export function openIbkrGatewayLoginInBrowser(gatewayUrl = IBKR_DEFAULT_GATEWAY_URL, options = {}) {
  const loginUrl = buildIbkrGatewayLoginUrl(gatewayUrl);
  const allowCreate = options.allowCreate === true;
  const freshTab = shouldOpenFreshGatewayTab(options);
  const decision = decideGatewayTabOpen(options);
  const finish = (result, action, focus) => {
    recordGatewayTabDecision(decision, { ...result, action, focus });
    return { ...result, tabReason: decision.reason };
  };
  const openLoginPage = () => execFileSync("open", [loginUrl], { stdio: "ignore" });

  if (process.platform !== "darwin") {
    return finish(
      {
        opened: false,
        reused: false,
        loginUrl,
        hint: `Open this URL manually: ${loginUrl}`,
      },
      "skipped",
      "unsupported"
    );
  }
  if (freshTab && allowCreate) {
    openLoginPage();
    return finish(
      { opened: true, reused: false, loginUrl, reason: "fresh_tab" },
      "opened",
      "fresh"
    );
  }
  const existing = focusExistingIbkrLoginTab();
  if (existing === "reused") {
    return finish({ opened: false, reused: true, loginUrl }, "reused", existing);
  }
  if (!allowCreate || existing !== "missing") {
    const reason = existing === "unknown" ? "browser_unchecked" : "already_prompted";
    return finish({ opened: false, reused: false, loginUrl, reason }, "skipped", existing);
  }
  openLoginPage();
  return finish({ opened: true, reused: false, loginUrl }, "opened", existing);
}
