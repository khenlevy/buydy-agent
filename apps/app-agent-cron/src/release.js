#!/usr/bin/env node
import logger from "@buydy/se-logger";
import {
  isLaunchAgentLoaded,
  releaseAgentTarget,
  startTraderSchedulerTimers,
  stopLocalMacAgentRelease,
  stopTraderSchedulerTimers,
  verifyLocalLoopbackSocketBindings,
} from "./deploy/releaseLocalMac.js";
import { checkOllamaHealth } from "@buydy/se-ollama";
import { localMacDeployConfig } from "../deployConfig.js";
import { hydrateAgentConfigEnv } from "./security/ensureAgentSshTunnel.js";
import { verifyZeroInboundPosture } from "./security/verifyZeroInboundPosture.js";
import { runLiveClientCommand } from "./deploy/liveClient.js";
import { resolveReleaseProfile } from "./deploy/releaseProfile.js";
import { traderLaunchdLabel } from "./security/agentLaunchProfile.js";
import { agentHomeDir } from "./deploy/releaseLocalMac/localMacPaths.js";

const args = new Set(process.argv.slice(2));

async function main() {
  const isStartTimers = args.has("--start-timers") || args.has("--start");
  // Pin the profile before hydrate so a release shell that exported the other profile
  // cannot keep this run on the wrong env file. A release is production unless --dev.
  const profile = resolveReleaseProfile(args, process.env);
  if (profile.error) {
    process.stderr.write(`${profile.error}\n`);
    process.exit(1);
  }
  if (profile.agentProfile === "live") {
    const res = await runLiveClientCommand(args);
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    if (!res.ok) process.exit(1);
    return;
  }
  if (args.has("--pause")) {
    process.stderr.write("--pause works on the live agent only; stop a dev trader instead.\n");
    process.exit(1);
  }
  process.env.NODE_ENV = profile.nodeEnv;
  process.env.AGENT_ENV_PROFILE = profile.agentEnvProfile;
  process.env.AGENT_PROFILE = profile.agentProfile;
  hydrateAgentConfigEnv(process.env);

  if (isStartTimers) {
    const res = startTraderSchedulerTimers(process.env);
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    if (!res.ok || !res.timersRunning) process.exit(1);
    return;
  }

  if (args.has("--stop-timers")) {
    const res = stopTraderSchedulerTimers(process.env);
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    if (res.timersRunning) process.exit(1);
    return;
  }

  if (args.has("--stop") || args.has("--rollback")) {
    const res = stopLocalMacAgentRelease();
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    return;
  }

  if (args.has("--verify-only")) {
    const posture = verifyZeroInboundPosture(process.env);
    const socketCheck = verifyLocalLoopbackSocketBindings();
    const sshTunnel = {
      mongoTunnel: { listening: socketCheck.ok },
      apiTunnel: { listening: socketCheck.ok },
    };
    const model =
      process.env.OLLAMA_MODEL || process.env.AGENT_LLM_MODEL || localMacDeployConfig.defaultModel;
    const ollamaHealth = await checkOllamaHealth({
      baseUrl: `http://${localMacDeployConfig.ollamaBindHost}`,
      model,
    });
    const timersRunning = isLaunchAgentLoaded(traderLaunchdLabel(process.env, agentHomeDir));
    const tunnelsOk = Boolean(sshTunnel.mongoTunnel?.listening && sshTunnel.apiTunnel?.listening);
    const report = {
      ok: Boolean(
        socketCheck.ok &&
          ollamaHealth.ok &&
          ollamaHealth.hasRequestedModel &&
          (!timersRunning || tunnelsOk)
      ),
      timersRunning,
      securityPosture: posture,
      sshTunnel,
      socketCheck,
      ollamaHealth,
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.ok) process.exit(1);
    return;
  }

  const summary = await releaseAgentTarget({
    skipModelPull: args.has("--skip-model-pull"),
    startTimers: !args.has("--no-start"),
  });
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  if (!summary.ok) process.exit(1);
}

main().catch((err) => {
  logger.business("[release:agent] fatal", {
    error: err?.message || String(err),
  });
  process.exit(1);
});
