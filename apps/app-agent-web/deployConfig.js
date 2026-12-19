/**
 * Local Mac install of `@buydy/app-agent-web`. The trace page runs only on this Mac.
 * There is no droplet target and no Dockerfile.
 */
export const localMacDeployConfig = Object.freeze({
  target: "local-mac",
  launchdLabel: "co.buydy.app-agent-web",
});
