import { IBKR_DEFAULT_GATEWAY_URL, IBKR_GATEWAY_LOGIN_PATH } from "../config.js";

export const IBKR_CLIENT_PORTAL_ZIP_URL =
  "https://download2.interactivebrokers.com/portal/clientportal.gw.zip";

export const MACOS_ARM64_JRE_TAR_URL =
  "https://api.adoptium.net/v3/binary/latest/21/ga/mac/aarch64/jre/hotspot/normal/eclipse";

export const IBKR_DEFAULT_GATEWAY_PORT = 5055;

/** Password of the gateway's bundled self-signed `vertx.jks` (public IBKR default, not a secret). */
export const IBKR_GATEWAY_KEYSTORE_PASSWORD = "mywebapi";

/**
 * Vert.x `CorsHandler` regex for the gateway. Only the gateway's own login page
 * (`https://localhost:5055` or `https://127.0.0.1:5055`) may send a browser
 * `Origin`. Any other site open in the browser gets `403 CORS Rejected`, so a web
 * page cannot drive the logged-in gateway. Node calls send no `Origin` and are
 * unaffected. `[.]` avoids backslashes inside the YAML double-quoted string.
 */
export function ibkrGatewayCorsOriginPattern(port = IBKR_DEFAULT_GATEWAY_PORT) {
  return `https://(localhost|127[.]0[.]0[.]1):${Number(port) || IBKR_DEFAULT_GATEWAY_PORT}`;
}

/**
 * Generates a locked-down `root/conf.yaml` for IBKR Client Portal Gateway
 * that only accepts connections from `127.0.0.1` (blocks LAN/Wi-Fi access).
 *
 * @param {{ listenPort?: number, listenSsl?: boolean }} [options]
 */
export function buildLockedIbkrGatewayConfYaml(options = {}) {
  const port = Number(options.listenPort) || IBKR_DEFAULT_GATEWAY_PORT;
  const ssl = options.listenSsl !== false;
  return `ip2loc: "on"
proxyRemoteSsl: true
proxyRemoteHost: "https://api.ibkr.com"
listenPort: ${port}
listenSsl: ${ssl}
ccp: false
svcEnvironment: "v1"
sslCert: "vertx.jks"
sslPwd: "${IBKR_GATEWAY_KEYSTORE_PASSWORD}"
authDelay: 3000
portalBaseURL: ""
serverOptions:
    blockedThreadCheckInterval: 1000000
    eventLoopPoolSize: 20
    workerPoolSize: 20
    maxWorkerExecuteTime: 100
    internalBlockingPoolSize: 20
cors:
    origin.allowed: "${ibkrGatewayCorsOriginPattern(port)}"
    allowCredentials: false
webApps:
    - name: "demo"
      index: "index.html"
ips:
  allow:
    - 127.0.0.1
    - 0:0:0:0:0:0:0:1
  deny: []
`;
}

/** Gateway base URL without trailing slashes (defaults to the loopback gateway). */
export function normalizeGatewayUrl(gatewayUrl) {
  return (gatewayUrl || IBKR_DEFAULT_GATEWAY_URL).replace(/\/+$/, "");
}

/** Browser login URL (prefer `localhost` hostname per IBKR gateway docs). */
export function buildIbkrGatewayLoginUrl(gatewayUrl = IBKR_DEFAULT_GATEWAY_URL) {
  const parsed = new URL(gatewayUrl.replace(/\/+$/, ""));
  parsed.hostname = "localhost";
  return `${parsed.origin}${IBKR_GATEWAY_LOGIN_PATH}`;
}
