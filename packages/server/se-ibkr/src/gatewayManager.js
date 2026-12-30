/**
 * Public entry point for the local IBKR Client Portal Gateway manager. Each concern lives
 * in `./gateway/`:
 *
 * - `gatewayConfig.js`      download URLs, locked loopback `conf.yaml`, login URL
 * - `vertxLoopbackPatch.js` Vert.x `0.0.0.0` → `127.0.0.1` bind patch
 * - `zipArchive.js`       zip and jar reads on Mac and Windows
 * - `javaRuntime.js`        Java runtime discovery
 * - `loginTab.js`           browser login tab reuse/open decisions (never submits credentials)
 * - `gatewayJson.js`        loopback JSON fetch, test override, tickle parsing
 * - `gatewayStatus.js`      status probe and human diagnosis
 * - `bridgeRebuild.js`      SSO bridge rebuild (validate, reauthenticate, guarded ssodh)
 * - `maintainSession.js`    `/tickle` keepalive with penalty-box and cooldown guards
 * - `gatewayProcess.js`     setup, start, stop, cert trust
 */
export {
  IBKR_CLIENT_PORTAL_ZIP_URL,
  portableJreDownload,
  ibkrGatewayCorsOriginPattern,
  buildLockedIbkrGatewayConfYaml,
  buildIbkrGatewayLoginUrl,
} from "./gateway/gatewayConfig.js";
export { patchVertxLoopbackBindClasses } from "./gateway/vertxLoopbackPatch.js";
export { checkJavaRuntime } from "./gateway/javaRuntime.js";
export {
  decideGatewayTabOpen,
  shouldOpenFreshGatewayTab,
  openIbkrGatewayLoginInBrowser,
} from "./gateway/loginTab.js";
export {
  setIbkrGatewayFetchForTests,
  resetIbkrGatewayFetchForTests,
} from "./gateway/gatewayJson.js";
export { checkIbkrGatewayStatus, diagnoseIbkrGatewayConnection } from "./gateway/gatewayStatus.js";
export { maintainIbkrBrokerageSession } from "./gateway/maintainSession.js";
export {
  setupIbkrGatewayFiles,
  startIbkrGatewayProcess,
  stopIbkrGatewayProcess,
  ensureIbkrGatewayProcessRunning,
  trustIbkrGatewayCertOnMac,
} from "./gateway/gatewayProcess.js";
