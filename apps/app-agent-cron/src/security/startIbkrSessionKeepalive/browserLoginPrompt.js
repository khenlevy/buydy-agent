// Opens (or focuses) the manual IBKR gateway login tab at most once per cooldown. Never submits credentials.

import {
  buildIbkrGatewayLoginUrl,
  openIbkrGatewayLoginInBrowser,
  readPersistedIbkrSafetyState,
  resolveIbkrSafetyStatePath,
  writePersistedIbkrSafetyState,
} from "@buydy/se-ibkr";

/** One new login tab per outage. An existing localhost:5055 tab is focused instead. */
export const BROWSER_LOGIN_PROMPT_COOLDOWN_MS = 6 * 60 * 60 * 1000;

const PROMPT_REASONS = new Set(["tickle_401", "sso_expiring"]);

/** True when `browserLoginPromptAt` (ISO) is a valid time inside the cooldown. */
function promptedWithinCooldown(promptedAtIso) {
  const promptedAt = Date.parse(promptedAtIso || "");
  return Number.isFinite(promptedAt) && Date.now() - promptedAt < BROWSER_LOGIN_PROMPT_COOLDOWN_MS;
}

/** Whether the persisted safety state shows a login tab opened inside the cooldown. */
export function browserLoginPromptedRecently() {
  return promptedWithinCooldown(
    readPersistedIbkrSafetyState(resolveIbkrSafetyStatePath()).browserLoginPromptAt
  );
}

/** Open or reuse the login tab; a throw counts as neither opened nor reused. */
function openLoginTab(env, status, allowCreate) {
  const fallback = {
    opened: false,
    reused: false,
    loginUrl: buildIbkrGatewayLoginUrl(env.IBKR_GATEWAY_URL),
  };
  try {
    const tickleStatus = status?.apiProbe?.tickleStatus ?? status?.tickleStatus ?? null;
    return openIbkrGatewayLoginInBrowser(env.IBKR_GATEWAY_URL, {
      allowCreate,
      freshTab: false,
      trigger: status?.reason || "tickle_failure",
      tickleStatus,
    });
  } catch {
    return fallback;
  }
}

/**
 * Returns `maybePromptBrowserLogin(status)`: for a lost session, a 401 or an expiring SSO it
 * opens/focuses the login tab (a new tab only with `status.allowCreate` or past the cooldown),
 * stamps `browserLoginPromptAt` when a tab opened, and logs only when the outcome changes.
 *
 * @param {{ env: NodeJS.ProcessEnv, log?: { business?: Function } }} deps
 */
export function createBrowserLoginPrompter({ env, log }) {
  let lastLogKey = null;

  return function maybePromptBrowserLogin(status) {
    if (!status?.sessionLost && !PROMPT_REASONS.has(status?.reason)) return;
    const safetyPath = resolveIbkrSafetyStatePath();
    const persisted = readPersistedIbkrSafetyState(safetyPath);
    const allowCreate =
      status?.allowCreate === true ? true : !promptedWithinCooldown(persisted.browserLoginPromptAt);
    const result = openLoginTab(env, status, allowCreate);
    if (result.opened) {
      writePersistedIbkrSafetyState(safetyPath, {
        browserLoginPromptAt: new Date().toISOString(),
      });
    }
    const logKey = result.opened ? "opened" : result.reused ? "reused" : "skipped";
    if (logKey === lastLogKey) return;
    lastLogKey = logKey;
    log?.business?.("[app-agent-cron] ibkr-browser-login-prompt", {
      opened: result.opened === true,
      reused: result.reused === true,
      loginUrl: result.loginUrl,
      autoLogin: false,
      reason: status?.reason === "sso_expiring" ? "sso_expiring" : "sso_requires_browser",
    });
  };
}
