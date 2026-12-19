// Public entry for the local Mac agent release: plists, launchctl, Ollama daemon, loopback guard, timers.
// Each concern lives in ./releaseLocalMac/<module>.js; this file only re-exports them.

export {
  buildOllamaLaunchAgentPlist,
  buildTraderLaunchAgentPlist,
} from "./releaseLocalMac/launchAgentPlists.js";
export {
  isLaunchAgentLoaded,
  loadLaunchAgent,
  unloadLaunchAgent,
} from "./releaseLocalMac/launchctl.js";
export { ensureOllamaLaunchAgent, stopOllamaDaemon } from "./releaseLocalMac/ollamaDaemon.js";
export {
  classifyLsofListeners,
  verifyLocalLoopbackSocketBindings,
} from "./releaseLocalMac/loopbackSockets.js";
export {
  traderLaunchAgentPlistPath,
  writeTraderLaunchAgentPlist,
} from "./releaseLocalMac/traderLaunchAgent.js";
export {
  startTraderSchedulerTimers,
  stopTraderSchedulerTimers,
} from "./releaseLocalMac/traderTimers.js";
export {
  releaseAgentTarget,
  stopLocalMacAgentRelease,
} from "./releaseLocalMac/releaseAgentTarget.js";
