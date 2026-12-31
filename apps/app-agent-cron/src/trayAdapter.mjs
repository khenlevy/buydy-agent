import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AGENT_MENU_DOT,
  AGENT_MENU_ITEM,
  BUYDY_TOKEN,
  agentMenuItems,
  needsStart,
  pauseAgent,
  readControl,
  resumeAgent,
} from "@buydy/se-agent";
import { resolveAgentProfile } from "@buydy/se-agent-profile";
import { readUpdateStatus } from "@buydy/se-agent-update";
import logger from "@buydy/se-logger";

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets");

async function loadSysTray() {
  const mod = await import("systray2");
  const SysTray = [mod?.default?.default, mod?.default, mod].find(
    (value) => typeof value === "function"
  );
  if (!SysTray) throw new Error("systray2 did not export a constructor");
  return SysTray;
}

function trayCopyDir() {
  if (process.platform === "darwin" && process.arch === "arm64") {
    const dir = path.join(ASSETS, "traybin");
    const binary = path.join(dir, "2.1.4", "tray_darwin_release");
    if (!fs.existsSync(binary)) {
      throw new Error("Apple Silicon tray helper is missing.");
    }
    fs.chmodSync(binary, 0o755);
    return dir;
  }
  const require = createRequire(import.meta.url);
  const pkgDir = path.dirname(require.resolve("systray2/package.json"));
  const name = process.platform === "win32" ? "tray_windows_release.exe" : "tray_darwin_release";
  const bundled = path.join(pkgDir, "traybin", name);
  if (fs.existsSync(bundled)) fs.chmodSync(bundled, 0o755);
  return true;
}

export function openCustomerUrl(url) {
  if (String(process.env.HEADLESS || "").toLowerCase() === "true") return;
  if (process.platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    return;
  }
  if (process.platform === "win32") {
    // `cmd /c start` would cut the address at its first `&`.
    spawn("rundll32", ["url.dll,FileProtocolHandler", url], {
      detached: true,
      stdio: "ignore",
    }).unref();
    return;
  }
  spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
}

function iconBase64() {
  const file =
    process.platform === "win32"
      ? path.join(ASSETS, "tray.ico")
      : path.join(ASSETS, "trayTemplate@2x.png");
  return fs.readFileSync(file).toString("base64");
}

/** The small centered status dots (16 pt, 2x) the agent menu marks items with. */
const dotIcons = new Map();
function dotBase64(color) {
  if (!dotIcons.has(color)) {
    const file = path.join(ASSETS, `trayDot-${color}@2x.png`);
    dotIcons.set(color, fs.readFileSync(file).toString("base64"));
  }
  return dotIcons.get(color);
}

const DOT_TEXT = Object.freeze({ green: "🟢", blue: "🔵", orange: "🟠", red: "🔴" });

/** macOS draws the dot as text: the helper's item images do not show in its menus. */
function trayTitle(item, platform = process.platform) {
  const dot = platform === "darwin" ? DOT_TEXT[item.dot] : null;
  return dot ? `${dot} ${item.label}` : item.label;
}

/**
 * One fixed row per menu item. The helper can change or hide a row but never add one, so a row
 * the menu does not have now is there from the start, hidden.
 */
const TRAY_ROWS = Object.freeze([
  AGENT_MENU_ITEM.buydyLogin,
  AGENT_MENU_ITEM.brokerLogin,
  AGENT_MENU_ITEM.agentUi,
  AGENT_MENU_ITEM.buydyUi,
  AGENT_MENU_ITEM.startPause,
  AGENT_MENU_ITEM.quit,
  AGENT_MENU_ITEM.uninstall,
]);

function trayRow(id, item, platform) {
  if (!item) return { id, title: id, tooltip: "", enabled: false, hidden: true };
  return {
    id,
    title: trayTitle(item, platform),
    tooltip: item.tooltip,
    enabled: item.enabled,
    hidden: false,
    ...(item.dot && platform !== "darwin"
      ? { icon: dotBase64(item.dot), isTemplateIcon: false }
      : {}),
  };
}

/**
 * The tray menu from the agent menu (`se-agent` `agentMenuItems`, served by the local agent
 * server at `/api/menu`).
 *
 * @param {Array<{ id: string, label: string, enabled: boolean, done: boolean, tooltip: string }>} items
 */
export function buildTrayMenu(items, platform = process.platform) {
  return {
    icon: iconBase64(),
    isTemplateIcon: process.platform === "darwin",
    title: "",
    tooltip: "Buydy agent",
    items: TRAY_ROWS.map((id) =>
      trayRow(
        id,
        items.find((item) => item.id === id),
        platform
      )
    ),
  };
}

const MENU_REFRESH_MS = 10_000;
const LOADING_REFRESH_MS = 1_000;

/**
 * Items the tray keeps while the agent page is down (a restart, an update, a failed start): the
 * Buydy item with its dot orange or red, Start or Pause, and Quit.
 */
const WORKERLESS_ITEMS = new Set([
  AGENT_MENU_ITEM.buydyLogin,
  AGENT_MENU_ITEM.startPause,
  AGENT_MENU_ITEM.quit,
  AGENT_MENU_ITEM.uninstall,
]);

/**
 * The agent menu from the local agent server's `/api/menu`. While it does not answer, the tray
 * keeps a local menu, so the icon is up for as long as the agent process runs.
 *
 * @param {number} port the agent page's loopback port
 */
export async function readTrayMenu(port, fetchFn = fetch, { uninstallable = false } = {}) {
  try {
    const res = await fetchFn(`http://127.0.0.1:${port}/api/menu`);
    if (res.ok) return (await res.json()).items;
  } catch {
    // The agent page is restarting. The local menu below stands in until it answers.
  }
  let profileName = null;
  try {
    profileName = resolveAgentProfile(process.env).name;
  } catch {
    // Without a profile the menu still shows the agent as not running; the name is not shown then.
  }
  return agentMenuItems({
    control: readControl(),
    profileName,
    updateState: readUpdateStatus().state,
    running: false,
    buydyToken: BUYDY_TOKEN.valid,
    brokerLoggedIn: false,
    uninstallable,
  })
    .filter((item) => WORKERLESS_ITEMS.has(item.id))
    .map((item) =>
      item.id === AGENT_MENU_ITEM.buydyLogin ? { ...item, label: "Buydy Agent" } : item
    );
}

function clickedItem(action, items) {
  const clicked = action?.item || {};
  return (
    items.find((item) => item.id === clicked.id) ||
    items.find((item) => clicked.title === trayTitle(item)) ||
    null
  );
}

/**
 * Thin tray remote control over the agent menu. `readMenu` returns the menu items, each link
 * with its `href`. The tray refreshes every 10 seconds, every second while an item is loading, and
 * after each click. A failure returns started:false and does not throw.
 *
 * @param {{ readMenu: () => Promise<object[]>, onQuit: () => void, loadTray?: Function, copyDir?: string }} options
 */
export async function startTray(options) {
  if (String(process.env.HEADLESS || "").toLowerCase() === "true") {
    return { started: false, reason: "headless", stop() {}, update() {} };
  }
  if (process.platform !== "darwin" && process.platform !== "win32") {
    return { started: false, reason: "no_tray_platform", stop() {}, update() {} };
  }
  try {
    const load = options.loadTray || loadSysTray;
    const SysTray = await load();
    let items = await options.readMenu();
    // systray2 numbers these rows in place (`__id`); an update names its row by that number.
    const shown = buildTrayMenu(items);
    const tray = new SysTray({
      menu: shown,
      debug: false,
      copyDir: options.copyDir ?? trayCopyDir(),
    });
    if (typeof tray.ready === "function") await tray.ready();
    const refresh = async () => {
      try {
        const next = await options.readMenu();
        if (JSON.stringify(next) === JSON.stringify(items)) return;
        items = next;
        // `update-menu` redraws only the icon and its tooltip. A row changes with `update-item`.
        buildTrayMenu(items).items.forEach((row, index) => {
          const { __id } = shown.items[index];
          tray.sendAction({ type: "update-item", item: { ...row, __id }, seq_id: -1 });
        });
      } catch {
        // The worker is restarting for an update. The next refresh redraws the menu.
      }
    };
    tray.onClick(async (action) => {
      const item = clickedItem(action, items);
      if (!item || !item.enabled) return;
      if (item.href) openCustomerUrl(item.href);
      else if (item.id === AGENT_MENU_ITEM.startPause) {
        if (needsStart(readControl())) resumeAgent();
        else pauseAgent();
      } else if (item.id === AGENT_MENU_ITEM.quit) {
        options.onQuit();
        return;
      } else if (item.id === AGENT_MENU_ITEM.uninstall && options.onUninstall) {
        options.onUninstall();
        return;
      }
      await refresh();
    });
    let stopped = false;
    let timer = null;
    const schedule = () => {
      if (stopped) return;
      const loading = items.some((item) => item.dot === AGENT_MENU_DOT.blue);
      timer = setTimeout(
        () => refresh().finally(schedule),
        loading ? LOADING_REFRESH_MS : MENU_REFRESH_MS
      );
      timer.unref?.();
    };
    schedule();
    const handle = {
      started: true,
      pid: tray.process?.pid || null,
      update: refresh,
      stop() {
        stopped = true;
        clearTimeout(timer);
        tray.kill(false);
      },
    };
    // The menu-bar helper is its own process. When it dies, say so, so the owner can bring it back.
    tray.process?.once?.("exit", (code) => {
      const died = !stopped;
      stopped = true;
      clearTimeout(timer);
      if (died) options.onHelperExit?.(code);
    });
    return handle;
  } catch (err) {
    return {
      started: false,
      reason: err?.message || "tray_init_failed",
      stop() {},
      update() {},
    };
  }
}

const TRAY_RETRY_MS = 30_000;

/**
 * Keep the menu-bar icon up for as long as this process runs: start it, and start it again 30
 * seconds after a failed start or a helper that died. Every miss is logged with its reason.
 * HEADLESS and a platform without a menu bar are not misses.
 *
 * @param {{ readMenu: () => Promise<object[]>, onQuit: () => void, startTrayFn?: typeof startTray, retryMs?: number }} options
 * @returns {{ stop(): void, update(): Promise<void>|void, current(): object }}
 */
export function keepTray(options) {
  const start = options.startTrayFn || startTray;
  const retryMs = options.retryMs ?? TRAY_RETRY_MS;
  let tray = { started: false, stop() {}, update() {} };
  let retry = null;
  let stopped = false;

  function later(reason) {
    if (stopped) return;
    logger.warn("[agent] menu-bar icon not shown, retrying", {
      action: "agentTrayDown",
      reason,
      retryMs,
    });
    retry = setTimeout(open, retryMs);
    retry.unref?.();
  }

  async function open() {
    retry = null;
    if (stopped) return;
    tray = await start({
      readMenu: options.readMenu,
      onQuit: options.onQuit,
      onUninstall: options.onUninstall,
      onHelperExit: (code) => later(`tray_helper_exited_${code ?? "signal"}`),
    });
    if (tray.started) return;
    if (tray.reason === "headless" || tray.reason === "no_tray_platform") return;
    later(
      String(tray.reason || "tray_init_failed").startsWith("tray_")
        ? tray.reason
        : "tray_init_failed"
    );
  }

  const ready = open();
  return {
    ready,
    current: () => tray,
    update: () => tray.update(),
    stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      tray.stop();
    },
  };
}
