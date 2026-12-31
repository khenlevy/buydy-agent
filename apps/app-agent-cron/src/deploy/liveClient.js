// Single job: control and check the owner's live trader, which is the same client install every user
// runs (`~/.buydy-agent`, login item `co.buydy.agent`). The repo never runs the live profile: a push
// to main publishes, and the install updates itself. sim and paper stay repo-run dev tools.
import fs from "node:fs";
import { readControl } from "@buydy/se-agent";
import { AGENT_PROFILES, customerCurrentPath, resolveReadStorage } from "@buydy/se-agent-profile";
import { checkForUpdate, readUpdateStatus } from "@buydy/se-agent-update";
import {
  CLIENT_LOGIN_LABEL,
  registerLoginItem,
  unregisterLoginItem,
} from "../install/loginItem.js";
import { isLaunchAgentLoaded } from "./releaseLocalMac/launchctl.js";
import { agentHomeDir } from "./releaseLocalMac/localMacPaths.js";

/** The Node the one-line installer puts in place; the repo's own Node may be older. */
const CLIENT_NODE = "/opt/homebrew/opt/node@24/bin/node";

const INSTALL_HINT =
  "Install it with: curl -fsSL https://raw.githubusercontent.com/khenlevy/buydy-agent/main/install.sh | bash";

function refusal(reason, message) {
  return { ok: false, target: "live-client", reason, message };
}

/** Labels that use the one IBKR gateway session, so they never run beside the live client. */
function blockingLabels(isLoaded) {
  return Object.values(AGENT_PROFILES)
    .filter((profile) => profile.accountKind !== "none")
    .map((profile) => profile.launchdLabel)
    .filter((label) => isLoaded(label));
}

async function pageHealth(port, fetchFn) {
  try {
    const res = await fetchFn(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? await res.json() : null;
  } catch {
    // The page is down; the report says so.
    return null;
  }
}

/** What runs now, which release it is, and whether that is the published one. */
export async function readLiveClientStatus(deps = {}) {
  const isLoaded = deps.isLoaded || isLaunchAgentLoaded;
  const installed = (deps.exists || fs.existsSync)(customerCurrentPath());
  if (!installed) return refusal("client_not_installed", INSTALL_HINT);
  const { dir } = resolveReadStorage(agentHomeDir, "live");
  const control = (deps.readControl || readControl)(dir);
  const [update, health] = await Promise.all([
    (deps.checkForUpdate || checkForUpdate)().catch((err) => ({ error: err?.message })),
    pageHealth(AGENT_PROFILES.live.tracePort, deps.fetchFn || fetch),
  ]);
  const timersRunning = isLoaded(CLIENT_LOGIN_LABEL);
  const otherTraders = blockingLabels(isLoaded);
  const upToDate = update.error ? null : update.updateAvailable === false;
  return {
    ok:
      timersRunning &&
      !otherTraders.length &&
      upToDate === true &&
      health !== null &&
      control.status === "running" &&
      !control.paused,
    target: "live-client",
    timersRunning,
    otherTraders,
    installedSha: update.currentSha || null,
    publishedSha: update.manifest?.sha || null,
    upToDate,
    updateError: update.error || null,
    updateStatus: (deps.readUpdateStatus || readUpdateStatus)(),
    control,
    health,
    storageDir: dir,
  };
}

export function startLiveClient(deps = {}) {
  const exists = deps.exists || fs.existsSync;
  if (!exists(customerCurrentPath()) || !exists(CLIENT_NODE)) {
    return refusal("client_not_installed", INSTALL_HINT);
  }
  const blocking = blockingLabels(deps.isLoaded || isLaunchAgentLoaded);
  if (blocking.length) {
    return {
      ...refusal("ibkr_gateway_in_use_by_other_profile", "Stop that trader first."),
      blocking,
    };
  }
  (deps.register || registerLoginItem)({ nodePath: CLIENT_NODE });
  return { ok: true, target: "live-client", action: "start", label: CLIENT_LOGIN_LABEL };
}

/** Stop until `yarn agent:start:prod`: the login item goes too, so a restart does not revive it. */
export function stopLiveClient(deps = {}) {
  (deps.unregister || unregisterLoginItem)();
  return { ok: true, target: "live-client", action: "stop", label: CLIENT_LOGIN_LABEL };
}

/** The live half of `release.js`: start, stop, or (for a release and a verify) the status. */
export function runLiveClientCommand(args, deps = {}) {
  if (args.has("--start-timers") || args.has("--start")) return startLiveClient(deps);
  if (args.has("--stop-timers") || args.has("--stop")) return stopLiveClient(deps);
  return readLiveClientStatus(deps);
}
