// Single job: control and check the owner's live trader, which is the same client install every user
// runs (`~/.buydy-agent`, login item `co.buydy.agent`). The repo never runs the live profile: a push
// to main publishes, and the install updates itself. sim and paper stay repo-run dev tools.
import fs from "node:fs";
import { pauseAgent, readControl, resumeAgent } from "@buydy/se-agent";
import { AGENT_PROFILES, customerCurrentPath, resolveReadStorage } from "@buydy/se-agent-profile";
import { checkForUpdate, readUpdateStatus } from "@buydy/se-agent-update";
import {
  CLIENT_LOGIN_LABEL,
  registerLoginItem,
  unregisterLoginItem,
} from "../install/loginItem.js";
import { LAUNCHER_STATE, probeLauncher } from "../install/launcherLock.js";
import { isLaunchAgentLoaded, isLaunchAgentRunning } from "./releaseLocalMac/launchctl.js";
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
  const timersRunning = await isClientRunning(deps);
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The launcher runs, from its login item or started by hand. */
async function isClientRunning(deps) {
  if ((deps.isRunning || isLaunchAgentRunning)(CLIENT_LOGIN_LABEL)) return true;
  return (await (deps.probe || probeLauncher)()).state === LAUNCHER_STATE.running;
}

/** The page answers within `tries` looks; a launcher that just started needs a few seconds. */
async function pageAnswers(deps, tries = 6) {
  for (let i = 0; i < tries; i += 1) {
    if (i) await (deps.sleep || sleep)(5_000);
    if (await pageHealth(AGENT_PROFILES.live.tracePort, deps.fetchFn || fetch)) return true;
  }
  return false;
}

/**
 * Start, safe to repeat. A healthy agent is left alone, a paused one resumes, and one that is
 * stopped or broken (its trader exited, or its page is gone) is started again.
 */
export async function startLiveClient(deps = {}) {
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
  const { dir } = resolveReadStorage(agentHomeDir, "live");
  const control = (deps.readControl || readControl)(dir);
  if (control.paused) (deps.resume || resumeAgent)(dir);
  const done = {
    ok: true,
    target: "live-client",
    label: CLIENT_LOGIN_LABEL,
    resumed: control.paused,
  };
  const running = await isClientRunning(deps);
  if (running) {
    const updating = (deps.readUpdateStatus || readUpdateStatus)()?.state === "updating";
    const healthy = updating || (control.status !== "error" && (await pageAnswers(deps)));
    if (healthy) return { ...done, action: "already_running" };
  }
  (deps.register || registerLoginItem)({ nodePath: CLIENT_NODE });
  return { ...done, action: running ? "restarted" : "started" };
}

/** Pause before the next cycle. The agent, its page and its menu stay up; start resumes it. */
export function pauseLiveClient(deps = {}) {
  if (!(deps.exists || fs.existsSync)(customerCurrentPath())) {
    return refusal("client_not_installed", INSTALL_HINT);
  }
  const { dir } = resolveReadStorage(agentHomeDir, "live");
  (deps.pause || pauseAgent)(dir);
  return { ok: true, target: "live-client", action: "paused", label: CLIENT_LOGIN_LABEL };
}

/**
 * Stop until `yarn agent:start:prod`: the login item goes too, so a restart does not revive it.
 * Ok only once no launcher runs: one started by hand is not ended by removing the login item.
 */
export async function stopLiveClient(deps = {}) {
  (deps.unregister || unregisterLoginItem)();
  for (let i = 0; i < 20; i += 1) {
    if (i) await (deps.sleep || sleep)(1_000);
    if (!(await isClientRunning(deps))) {
      return { ok: true, target: "live-client", action: "stopped", label: CLIENT_LOGIN_LABEL };
    }
  }
  return refusal("client_still_running", "Quit it from the Buydy menu, then check again.");
}

/** The live half of `release.js`: start, pause, stop, or (release and verify) the status. */
export function runLiveClientCommand(args, deps = {}) {
  if (args.has("--start-timers") || args.has("--start")) return startLiveClient(deps);
  if (args.has("--pause")) return pauseLiveClient(deps);
  if (args.has("--stop-timers") || args.has("--stop")) return stopLiveClient(deps);
  return readLiveClientStatus(deps);
}
