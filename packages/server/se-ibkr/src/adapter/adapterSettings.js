import { assertTradingModeAccountMatch, resolveIbkrConfig } from "../config.js";
import { IBKR_SSODH_POST_INIT_PAUSE_MS } from "../safety/constants.js";
import { explicitShareCap } from "../safety/contractLots.js";
import { ibkrLoopbackFetch } from "../loopbackFetch.js";

/** `explicit` when given, else `whenCustomFetch` for injected fetches, else `undefined` (module default). */
function testAwareDefault(explicit, usingCustomFetch, whenCustomFetch) {
  if (explicit !== undefined) return explicit;
  return usingCustomFetch ? whenCustomFetch : undefined;
}

function resolveOwnerUserId(options, baseConfig) {
  return (
    (typeof options.ownerUserId === "string" && options.ownerUserId.trim()) ||
    (typeof baseConfig.ownerUserId === "string" && baseConfig.ownerUserId.trim()) ||
    "local-owner"
  );
}

/** Injected fetches (tests) run unpaced unless `enablePacing: true`. */
function resolvePacerOptions(options, usingCustomFetch) {
  let minGlobalSpacingMs = options.minGlobalSpacingMs;
  if (minGlobalSpacingMs === undefined && usingCustomFetch && options.enablePacing !== true) {
    minGlobalSpacingMs = 0;
  }
  return {
    minGlobalSpacingMs,
    enableEndpointPacing:
      options.enablePacing !== undefined ? options.enablePacing : !usingCustomFetch,
    maxReqPerSec: options.maxReqPerSec,
    nowFn: options.nowFn,
    sleepFn: options.sleepFn,
  };
}

function resolveSsodhPostInitPauseMs(options, usingCustomFetch) {
  if (options.ssodhPostInitPauseMs !== undefined) {
    return Math.max(0, Number(options.ssodhPostInitPauseMs) || 0);
  }
  return usingCustomFetch ? 0 : IBKR_SSODH_POST_INIT_PAUSE_MS;
}

/**
 * Resolves adapter options against `IBKR_*` env config. An injected `fetchFn` (tests)
 * turns off disk state, pacing, conid-symbol persistence and post-init pauses unless the
 * caller opts back in.
 *
 * @param {object} options createIbkrBrokerAdapter options
 */
export function resolveIbkrAdapterSettings(options = {}) {
  const baseConfig = resolveIbkrConfig(options.env || process.env);
  const gatewayUrl = (options.gatewayUrl || baseConfig.gatewayUrl).replace(/\/+$/, "");
  const tradingMode = options.tradingMode || baseConfig.tradingMode;
  const accountId = assertTradingModeAccountMatch(
    options.accountId || baseConfig.accountId,
    tradingMode
  );
  const usingCustomFetch = typeof options.fetchFn === "function";

  return {
    baseConfig,
    gatewayUrl,
    tradingMode,
    accountId,
    usingCustomFetch,
    fetchFn: options.fetchFn || ibkrLoopbackFetch,
    evaluateRisk: options.evaluateRisk || null,
    riskLimits: options.riskLimits || {},
    autoConfirmOrderWarnings: options.autoConfirmOrderWarnings !== false,
    ownerUserId: resolveOwnerUserId(options, baseConfig),
    onUnauthorized: typeof options.onUnauthorized === "function" ? options.onUnauthorized : null,
    nowMs: () => (options.nowFn ? options.nowFn() : Date.now()),
    maxSharesPerOrder: explicitShareCap(baseConfig.maxSharesPerOrder) ?? undefined,
    circuitOptions: {
      stateFilePath: testAwareDefault(options.stateFilePath, usingCustomFetch, false),
      nowFn: options.nowFn,
    },
    pacerOptions: resolvePacerOptions(options, usingCustomFetch),
    orderGuardOptions: {
      symbolCooldownMs:
        options.orderSymbolCooldownMs !== undefined
          ? options.orderSymbolCooldownMs
          : baseConfig.orderSymbolCooldownMs,
      maxOrdersPerHour: options.maxOrdersPerHour ?? baseConfig.maxOrdersPerHour,
      nowFn: options.nowFn,
    },
    ssodhPostInitPauseMs: resolveSsodhPostInitPauseMs(options, usingCustomFetch),
    conidSymbolFileOption: testAwareDefault(options.conidSymbolFile, usingCustomFetch, false),
  };
}
