#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {
  AGENT_MENU_ITEM,
  agentMenuItems,
  agentTraderLogDir,
  evaluateLiveTradingGate,
  pauseAgent,
  needsStart,
  readControl,
  BUYDY_TOKEN,
  buydyLoginNeeded,
  checkBuydyToken,
  createHealthMonitor,
  readBuydyAgentAccess,
  readCustomerHealth,
  readTraderHeartbeat,
  resumeAgent,
} from "@buydy/se-agent";
import {
  agentTracePort,
  loadCustomerEnv,
  resolveAgentProfile,
  isMainModule,
} from "@buydy/se-agent-profile";
import { buildIbkrGatewayLoginUrl } from "@buydy/se-ibkr";
import { readUpdateStatus } from "@buydy/se-agent-update";
import { readMachineStatus } from "./machineStatus.js";
import { renderAgentTrace } from "./renderAgentTrace.js";
import { renderControls } from "./trace/controlsView.js";
import { planModel, renderPlan } from "./trace/planView.js";
import { readPortfolio } from "./traderFiles.js";
import { AGENT_PLANS_LIVE } from "@buydy/iso-business-types/agentPlans";
import { startTraceRenderer } from "./traceRenderer.js";
import {
  maskedSettings,
  saveCustomerAgentToken,
  saveCustomerIbkrAccount,
} from "./customerSettings.js";
import {
  agentConnectCallback,
  agentConnectCors,
  buydyAgentAccessUrl,
  buydyRegisterUrl,
  newAgentConnectState,
  renderAgentConnected,
} from "./agentConnect.js";

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function html(res, body) {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

const MAX_BODY_BYTES = 16 * 1024;

/** A small JSON request body. A larger one is refused, so a local page cannot flood the server. */
async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error("request_too_large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

/** The agent menu with the address each link item opens. The tray and the page share it. */
function menuState({ env, port, read, health, buydyConnected, logDir }) {
  const control = read();
  const snapshot = health();
  const update = readUpdateStatus(env);
  const hrefs = {
    [AGENT_MENU_ITEM.agentUi]: `http://127.0.0.1:${port}/`,
    [AGENT_MENU_ITEM.buydyUi]: String(env.STOCKS_WEB_URL || "https://app.buydy.co"),
    [AGENT_MENU_ITEM.buydyLogin]: `http://127.0.0.1:${port}/connect`,
    [AGENT_MENU_ITEM.brokerLogin]:
      snapshot.ibkrLoginUrl || buildIbkrGatewayLoginUrl(env.IBKR_GATEWAY_URL),
  };
  const items = agentMenuItems({
    control,
    profileName: resolveAgentProfile(env).name,
    updateState: update?.state,
    // The owner page has no token of its own to ask with; it reports the saved one.
    buydyToken: buydyConnected
      ? buydyConnected()
        ? BUYDY_TOKEN.valid
        : BUYDY_TOKEN.missing
      : snapshot.buydyToken,
    heartbeat: readTraderHeartbeat(logDir),
    checking: buydyConnected ? { ...snapshot.checking, buydyToken: false } : snapshot.checking,
    brokerLoggedIn: snapshot.ibkrLoggedIn === true,
    // The launcher marks its worker; only an installed client offers Uninstall.
    uninstallable: env.BUYDY_AGENT_WORKER === "1",
  }).map((item) => (hrefs[item.id] ? { ...item, href: hrefs[item.id] } : item));
  return { items, control, health: snapshot, update };
}

/** The release this worker runs: the sha its code root was published with, or none for a source checkout. */
function runningReleaseSha(env) {
  try {
    return fs
      .readFileSync(path.join(String(env.BUYDY_AGENT_CODE || ""), ".buydy-source-sha"), "utf8")
      .trim();
  } catch {
    // A checkout of the monorepo has no published sha.
    return "";
  }
}

const TRACE_PATHS = new Set(["/", "/index.html", "/trace", "/trace.html"]);

/** The trace page. A client install renders it on first ask, before the first cycle writes it. */
function sendTrace(res, logDir, renderMissing) {
  const file = path.join(logDir, "trace.html");
  if (!fs.existsSync(file) && renderMissing) renderAgentTrace(logDir);
  if (!fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  sendFile(res, file, "text/html; charset=utf-8");
}

function sendFile(res, filePath, type) {
  res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  fs.createReadStream(filePath).pipe(res);
}

/**
 * The one loopback server of the agent UI. It always serves the trace page (`/`, `/trace`) and its
 * live status. With `controls` (a client install) it also serves the controls strip and the
 * pause and resume, settings, and Buydy connect endpoints the page calls. The agent menu
 * (`/api/menu`) is served in both modes, since the menu-bar icon reads it. The owner's trace server
 * is the same server without controls.
 */
export function createAgentServer(options = {}) {
  const controls = options.controls !== false;
  const env = options.env || process.env;
  const read = options.readControl || readControl;
  const pause = options.pauseAgent || pauseAgent;
  const resume = options.resumeAgent || resumeAgent;
  const health = options.readHealth || readCustomerHealth;
  // The menu and the Status view answer at once from the monitor; `/api/health` waits for all checks.
  const monitor = options.healthMonitor || createHealthMonitor({ env });
  const readMachine = options.readMachineStatus || readMachineStatus;
  const logDir = options.logDir || agentTraderLogDir();
  const connectState = options.agentConnectState || newAgentConnectState();
  const { buydyConnected } = options;
  const readAccess = options.readAgentAccess || readBuydyAgentAccess;
  // A saved token that Buydy refuses needs a new sign-in as much as a missing one.
  const loginNeeded = async () =>
    buydyLoginNeeded(await (options.checkToken || checkBuydyToken)(env));
  return http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const origin = req.headers.origin;
    try {
      if (TRACE_PATHS.has(url.pathname)) {
        sendTrace(res, logDir, controls);
        return;
      }
      if (url.pathname === "/trace-status.json") {
        const file = path.join(logDir, "trace-status.json");
        if (!fs.existsSync(file)) {
          json(res, 404, { error: "trace_not_ready" });
          return;
        }
        res.setHeader("Access-Control-Allow-Origin", !origin || origin === "null" ? "*" : origin);
        sendFile(res, file, "application/json");
        return;
      }
      // The menu-bar icon reads the menu in every mode: the owner's trader shows it too.
      if (url.pathname === "/api/menu" && req.method === "GET") {
        const state = await menuState({
          env,
          port: req.socket.localPort,
          read,
          health: monitor.read,
          buydyConnected,
          logDir,
        });
        json(res, 200, { items: state.items });
        return;
      }
      // Every tab of the page asks this to show the frozen-agent notice.
      if (url.pathname === "/api/access" && req.method === "GET") {
        const token = buydyConnected ? BUYDY_TOKEN.valid : monitor.read().buydyToken;
        const ended = token === BUYDY_TOKEN.expired;
        // Why it is frozen (free months over, or a failed payment), from the cached Buydy answer.
        const state = ended ? (await readAccess(env))?.access || null : null;
        json(res, 200, {
          ended,
          state,
          payUrl: buydyAgentAccessUrl(env.STOCKS_WEB_URL),
        });
        return;
      }
      // The Plan tab: real results from this computer's IBKR figures, the free months' dates from
      // Buydy, and the plan prices. Customers see the plans once they are live in Stripe; the
      // owner's own page (no controls) always does.
      if (url.pathname === "/api/plan" && req.method === "GET") {
        const access = await readAccess(env);
        const model = planModel({
          portfolio: readPortfolio(logDir),
          access,
          showPlans: AGENT_PLANS_LIVE || !controls,
        });
        json(res, 200, { html: renderPlan(model, buydyAgentAccessUrl(env.STOCKS_WEB_URL)) });
        return;
      }
      if (!controls && url.pathname === "/connect" && req.method === "GET") {
        // The owner's trader has its service token in the env file, so there is nothing to connect.
        res.writeHead(302, { location: String(env.STOCKS_WEB_URL || "https://app.buydy.co") });
        res.end();
        return;
      }
      if (!controls) {
        res.writeHead(404);
        res.end();
        return;
      }
      if (url.pathname === "/controls" && req.method === "GET") {
        const [state, machine] = await Promise.all([
          menuState({
            env,
            port: req.socket.localPort,
            read,
            health: monitor.read,
            buydyConnected,
            logDir,
          }),
          readMachine({ env }),
        ]);
        html(
          res,
          renderControls({
            menu: state.items,
            health: state.health,
            paused: state.control.paused === true,
            startable: needsStart(state.control),
            updateStatus: state.update,
            settings: maskedSettings(env),
            machine,
            release: runningReleaseSha(env),
          })
        );
        return;
      }
      if (url.pathname === "/api/agent-connect" && req.method === "OPTIONS") {
        const cors = agentConnectCors(origin);
        res.writeHead(cors["Access-Control-Allow-Origin"] ? 204 : 403, cors);
        res.end();
        return;
      }
      if (url.pathname === "/api/agent-connect" && req.method === "GET") {
        const port = req.socket.localPort;
        const needed = await loginNeeded();
        json(res, 200, {
          needed,
          url: needed
            ? buydyRegisterUrl(env.STOCKS_WEB_URL, {
                callback: agentConnectCallback(port),
                state: connectState,
              })
            : null,
        });
        return;
      }
      if (url.pathname === "/connected" && req.method === "GET") {
        html(res, renderAgentConnected());
        return;
      }
      if (url.pathname === "/connect" && req.method === "GET") {
        // Registration or sign-in that hands the agent token back to this page. With a working
        // token already saved, it opens Buydy. Once the free months end a new sign-in would be
        // refused too, so it opens the page that takes the payment.
        const token = await (options.checkToken || checkBuydyToken)(env);
        const needed = buydyLoginNeeded(token);
        const target =
          token === BUYDY_TOKEN.expired
            ? buydyAgentAccessUrl(env.STOCKS_WEB_URL)
            : needed
              ? buydyRegisterUrl(env.STOCKS_WEB_URL, {
                  callback: agentConnectCallback(req.socket.localPort),
                  state: connectState,
                })
              : String(env.STOCKS_WEB_URL || "https://app.buydy.co");
        res.writeHead(302, { location: target });
        res.end();
        return;
      }
      if (url.pathname === "/api/agent-connect" && req.method === "POST") {
        const cors = agentConnectCors(origin);
        if (!cors["Access-Control-Allow-Origin"]) {
          json(res, 403, { error: "origin_refused" });
          return;
        }
        const body = await readJsonBody(req);
        if (body.state !== connectState) {
          res.writeHead(403, { "content-type": "application/json", ...cors });
          res.end(JSON.stringify({ error: "state_refused" }));
          return;
        }
        try {
          saveCustomerAgentToken(body.token, env);
          monitor.recheck("buydyToken");
          res.writeHead(200, { "content-type": "application/json", ...cors });
          res.end(JSON.stringify({ saved: true }));
        } catch (err) {
          res.writeHead(400, { "content-type": "application/json", ...cors });
          res.end(JSON.stringify({ error: err?.message || "token_refused" }));
        }
        return;
      }
      if (url.pathname === "/api/health") {
        json(res, 200, await health(env));
        return;
      }
      if (url.pathname === "/api/settings") {
        json(res, 200, { settings: maskedSettings(env) });
        return;
      }
      if (url.pathname === "/api/control" && req.method === "GET") {
        const control = read();
        const gate = evaluateLiveTradingGate(env);
        json(res, 200, {
          profile: resolveAgentProfile(env).name,
          paused: control.paused === true,
          status: control.status || "running",
          liveArmed: gate.armed === true,
        });
        return;
      }
      if (url.pathname === "/api/control" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (body.action === "pause") pause();
        else if (body.action === "resume") resume();
        else {
          json(res, 400, { error: "unknown_action" });
          return;
        }
        json(res, 200, read());
        return;
      }
      if (url.pathname === "/api/preflight" && req.method === "POST") {
        json(res, 200, await health(env));
        return;
      }
      if (url.pathname === "/api/settings/ibkr-account" && req.method === "POST") {
        const body = await readJsonBody(req);
        try {
          saveCustomerIbkrAccount(body.account, env);
          json(res, 200, { saved: true });
        } catch (err) {
          json(res, 400, { error: err?.message || "account_refused" });
        }
        return;
      }
      if (url.pathname === "/api/settings/token" && req.method === "POST") {
        const body = await readJsonBody(req);
        try {
          saveCustomerAgentToken(body.token, env);
          monitor.recheck("buydyToken");
          json(res, 200, { saved: true });
        } catch (err) {
          json(res, 400, { error: err?.message || "token_refused" });
        }
        return;
      }
      res.writeHead(404);
      res.end();
    } catch (err) {
      json(res, 500, { error: err?.message || "server_error" });
    }
  });
}

export function listenAgentServer(options = {}) {
  const host = options.host || "127.0.0.1";
  if (host !== "127.0.0.1") {
    throw new Error("The agent UI binds 127.0.0.1 only.");
  }
  const port = options.port ?? agentTracePort(options.env || process.env);
  const server = createAgentServer(options);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}

const invoked = isMainModule(import.meta.url);
if (invoked) {
  loadCustomerEnv(process.env);
  // A client install: this process serves the page and keeps it rendered from the trader's logs.
  listenAgentServer()
    .then(() => startTraceRenderer(agentTraderLogDir()))
    .catch((err) => {
      process.stderr.write(`${err?.message || err}\n`);
      process.exit(1);
    });
}
