import {
  ERROR_STATUS,
  SETUP_NEEDED_STATUS,
  WAITING_FOR_BUYDY_STATUS,
  needsStart,
} from "./supervisorControl.js";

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

/** The dot colors the tray and the page draw beside an item. */
export const AGENT_MENU_DOT = Object.freeze({ green: "green", orange: "orange", red: "red" });

/**
 * @param {{ control: { paused?: boolean, status?: string }, profileName: string, updateState?: string, running?: boolean }} input
 */
export function agentStatusLabel({ control, profileName, updateState, running = true }) {
  if (updateState === "updating") return "Updating";
  if (!running) return "Agent not running";
  if (control?.status === SETUP_NEEDED_STATUS)
    return `Setup needed: ${control.detail || ""}`.trim();
  if (control?.status === ERROR_STATUS) return "Stopped on an error. Choose Start";
  if (control?.paused) return "Paused";
  if (control?.status === WAITING_FOR_BUYDY_STATUS) return "Not trading: Buydy is not connected";
  return `Running (${profileName === "live" ? "Live" : "Paper"})`;
}

/** Green while it runs, orange while paused or updating, red when stopped or failing. */
export function agentStatusDot({ control, updateState, running = true }) {
  if (updateState === "updating") return AGENT_MENU_DOT.orange;
  if (!running || control?.status === ERROR_STATUS) return AGENT_MENU_DOT.red;
  if (control?.paused || control?.status === SETUP_NEEDED_STATUS) return AGENT_MENU_DOT.orange;
  return AGENT_MENU_DOT.green;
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
 *   buydyConnected: boolean,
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
  const buydy = input.buydyConnected
    ? item(AGENT_MENU_ITEM.buydyLogin, "Buydy Logged In", status, false, agentStatusDot(input))
    : item(
        AGENT_MENU_ITEM.buydyLogin,
        "Buydy Login",
        `${status}. Register or sign in to connect the agent`,
        true,
        AGENT_MENU_DOT.red
      );
  return [
    { ...buydy, status },
    input.brokerLoggedIn
      ? item(
          AGENT_MENU_ITEM.brokerLogin,
          "Broker Logged In",
          "IBKR is signed in",
          false,
          AGENT_MENU_DOT.green
        )
      : item(
          AGENT_MENU_ITEM.brokerLogin,
          "Broker Login",
          "Sign in to the IBKR gateway",
          true,
          AGENT_MENU_DOT.red
        ),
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
