import { AGENT_PROFILES } from "@buydy/se-agent-profile";

/**
 * The env profile a `release.js` run uses. A release (full `yarn release` or `yarn release:agent`)
 * is production: it writes and starts the trader on `.env.production` (agent profile `live`).
 * Dev is an explicit opt-in: `yarn agent:start:dev`, or `release:agent --dev` (agent profile
 * `paper`, or `sim` when `AGENT_PROFILE=sim`). A dev run naming the live profile, or a production
 * run naming a dev profile, is refused: no command crosses from dev into real money or back.
 *
 * @param {Set<string>} args command-line flags
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ nodeEnv: "development"|"production", agentEnvProfile: "dev"|"production", agentProfile: string } | { error: string }}
 */
export function resolveReleaseProfile(args, env = {}) {
  let dev;
  if (args.has("--start-timers") || args.has("--start")) {
    const nodeEnv = String(env.NODE_ENV || "").trim();
    if (nodeEnv !== "development" && nodeEnv !== "production") {
      return { error: "Specify env: yarn agent:start:dev or yarn agent:start:prod" };
    }
    dev = nodeEnv === "development";
  } else {
    dev = args.has("--dev");
  }
  const asked = String(env.AGENT_PROFILE || "")
    .trim()
    .toLowerCase();
  // Stopping crosses nothing: `--stop-timers` stops the named profile (default live).
  if (args.has("--stop-timers") && AGENT_PROFILES[asked])
    dev = AGENT_PROFILES[asked].stage === "dev";
  const agentProfile = asked || (dev ? "paper" : "live");
  const row = AGENT_PROFILES[agentProfile];
  if (!row) return { error: `AGENT_PROFILE="${asked}" is not a profile (sim, paper, live).` };
  if ((row.stage === "dev") !== dev) {
    return {
      error: `AGENT_PROFILE=${agentProfile} is a ${row.stage} profile; this command runs ${dev ? "dev" : "production"}.`,
    };
  }
  return dev
    ? { nodeEnv: "development", agentEnvProfile: "dev", agentProfile }
    : { nodeEnv: "production", agentEnvProfile: "production", agentProfile };
}
