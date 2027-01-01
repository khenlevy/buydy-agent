import { BUYDY_TOKEN, buydyLoginNeeded } from "./buydyTokenCheck.js";
import {
  ERROR_STATUS,
  SETUP_NEEDED_STATUS,
  STARTING_STATUS,
  WAITING_FOR_BUYDY_STATUS,
  needsStart,
} from "./supervisorControl.js";
import { HEARTBEAT_STALE_MS } from "./traderHeartbeat.js";

/**
 * The agent's one menu. The tray and the agent page both draw it from here, so the items,
 * their labels, and their order never drift apart. The local agent server computes it
 * (`/api/menu`) and the launcher's tray shows what the server returns.
 */
export const AGENT_MENU_ITEM = Object.freeze({
  agentUi: "agent-ui",
  buydyUi: "buydy-ui",
  buydyLogin: "buydy-login",
  brokerLogin: "broker-login",
  startPause: "start-pause",
  quit: "quit",
  uninstall: "uninstall",
});

/** The dot colors the tray and the page draw beside an item. Blue only ever means loading. */
export const AGENT_MENU_DOT = Object.freeze({
  green: "green",
  blue: "blue",
  orange: "orange",
  red: "red",
});

const NOT_CONNECTED_LABEL = Object.freeze({
  [BUYDY_TOKEN.missing]: "Not trading: Buydy is not connected",
  [BUYDY_TOKEN.refused]: "Not trading: Buydy refused the saved sign-in",
  [BUYDY_TOKEN.expired]: "Frozen: your 3 free months have ended, so no new orders",
});

/** The trader process stopped reporting. Without a heartbeat to read, nothing is claimed. */
function traderSilent(heartbeat) {
  return Boolean(heartbeat) && Date.now() - heartbeat.at > HEARTBEAT_STALE_MS;
}

/** What the trader is on its way to: asked for, and not done yet. */
function pendingLabel({ control, buydyToken }) {
  const status = control?.status;
  if (control?.draining) return "Updating";
  if (control?.paused) return status === "running" ? "Pausing" : null;
  if (status === STARTING_STATUS || status === "paused") return "Starting";
  // Buydy accepts the new sign-in and the trader has not looked again yet.
  if (status === WAITING_FOR_BUYDY_STATUS && buydyToken === BUYDY_TOKEN.valid) return "Starting";
  return null;
}

/**
 * The agent's status line and its color, decided in one place so they never disagree. Green: cycles
 * work. Blue: loading. Orange: paused, or needs attention. Red: not trading.
 *
 * @param {{ control: object, profileName: string, updateState?: string, running?: boolean, buydyToken?: string, heartbeat?: object|null, checking?: Record<string, boolean> }} input
 * @returns {{ label: string, dot: string }}
 */
function agentStatus(input) {
  const { control, profileName, updateState, running = true, buydyToken, heartbeat } = input;
  const { green, blue, orange, red } = AGENT_MENU_DOT;
  const say = (label, dot) => ({ label, dot });
  if (updateState === "updating") return say("Updating", blue);
  if (!running) return say("Agent not running", red);
  if (control?.status === SETUP_NEEDED_STATUS)
    return say(`Setup needed: ${control.detail || ""}`.trim(), orange);
  if (control?.status === ERROR_STATUS) return say("Stopped on an error. Choose Start", red);
  if (traderSilent(heartbeat)) return say("The trader is not responding", red);
  if (input.checking?.buydyToken) return say("Checking the Buydy sign-in", blue);
  const pending = pendingLabel(input);
  if (pending === "Pausing" || pending === "Updating") return say(pending, blue);
  if (control?.paused) return say("Paused", orange);
  if (NOT_CONNECTED_LABEL[buydyToken]) return say(NOT_CONNECTED_LABEL[buydyToken], red);
  if (pending) return say(pending, blue);
  if (control?.status === WAITING_FOR_BUYDY_STATUS)
    return say("Not trading: Buydy is not connected", red);
  const mode = `Running (${profileName === "live" ? "Live" : "Paper"})`;
  if (heartbeat && !heartbeat.lastCycle) return say(`${mode}, first cycle in progress`, blue);
  if (heartbeat?.lastCycle?.ok === false) return say(`${mode}, but the last cycle failed`, orange);
  return say(mode, green);
}

export function agentStatusLabel(input) {
  return agentStatus(input).label;
}

export function agentStatusDot(input) {
  return agentStatus(input).dot;
}

function buydyItem(input, status, item) {
  const id = AGENT_MENU_ITEM.buydyLogin;
  if (input.checking?.buydyToken)
    return item(id, "Checking Buydy…", status, false, AGENT_MENU_DOT.blue);
  if (input.buydyToken === BUYDY_TOKEN.valid)
    return item(id, "Buydy Logged In", status, false, agentStatusDot(input));
  if (input.buydyToken === BUYDY_TOKEN.expired) {
    // A new sign-in would be refused too. Payment is what reopens the same token.
    const hint = `${status}. Pay on Buydy to resume`;
    return item(id, "Resume Agent", hint, true, AGENT_MENU_DOT.red);
  }
  if (buydyLoginNeeded(input.buydyToken)) {
    const hint = `${status}. Register or sign in to connect the agent`;
    return item(id, "Buydy Login", hint, true, AGENT_MENU_DOT.red);
  }
  const hint = `${status}. Buydy did not answer, so the sign-in could not be checked`;
  return item(id, "Buydy Not Answering", hint, false, AGENT_MENU_DOT.orange);
}

function brokerItem(input, item) {
  const id = AGENT_MENU_ITEM.brokerLogin;
  if (input.checking?.broker)
    return item(id, "Checking Broker…", "Asking the IBKR gateway", false, AGENT_MENU_DOT.blue);
  if (input.brokerLoggedIn)
    return item(id, "Broker Logged In", "IBKR is signed in", false, AGENT_MENU_DOT.green);
  return item(id, "Broker Login", "Sign in to the IBKR gateway", true, AGENT_MENU_DOT.red);
}

/**
 * The menu in order. The Buydy item carries the agent's state: its dot is the status color and
 * its tooltip the status line, so there is no separate status row. Signed out, it is the login
 * action; signed in, it is disabled. The broker item is green and disabled when signed in, red
 * when signed out.
 *
 * @param {{
 *   control: { paused?: boolean, status?: string },
 *   profileName: string,
 *   updateState?: string,
 *   running?: boolean,
 *   buydyToken: string,
 *   heartbeat?: object|null,
 *   checking?: Record<string, boolean>,
 *   brokerLoggedIn: boolean,
 *   uninstallable?: boolean,
 * }} input
 * @returns {Array<{ id: string, label: string, enabled: boolean, dot: string|null, tooltip: string, status?: string }>}
 */
export function agentMenuItems(input) {
  const item = (id, label, tooltip, enabled = true, dot = null) => ({
    id,
    label,
    enabled,
    dot,
    tooltip,
  });
  const status = agentStatusLabel(input);
  return [
    { ...buydyItem(input, status, item), status },
    brokerItem(input, item),
    item(AGENT_MENU_ITEM.agentUi, "Buydy Agent UI", "Open the agent page"),
    item(AGENT_MENU_ITEM.buydyUi, "Buydy UI", "Open Buydy"),
    item(
      AGENT_MENU_ITEM.startPause,
      needsStart(input.control) ? "Start" : "Pause",
      needsStart(input.control)
        ? "Start the trader again"
        : "Pause trading before the next cycle. Stops are not watched while paused"
    ),
    item(AGENT_MENU_ITEM.quit, "Quit", "Stop the agent until you next log in to this computer"),
    // Only an installed client can remove itself; the owner's checkout is never uninstalled.
    ...(input.uninstallable
      ? [
          item(
            AGENT_MENU_ITEM.uninstall,
            "Uninstall…",
            "Remove the agent and everything it set up from this computer"
          ),
        ]
      : []),
  ];
}
