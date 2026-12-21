import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AGENT_MENU_ITEM, pauseAgent, readControl, resumeAgent } from "@buydy/se-agent";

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
    spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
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

function trayTitle(item) {
  return item.label;
}

/**
 * The tray menu from the agent menu (`se-agent` `agentMenuItems`, served by the local agent
 * server at `/api/menu`).
 *
 * @param {Array<{ id: string, label: string, enabled: boolean, done: boolean, tooltip: string }>} items
 */
export function buildTrayMenu(items) {
  return {
    icon: iconBase64(),
    isTemplateIcon: process.platform === "darwin",
    title: "",
    tooltip: "Buydy agent",
    items: items.map((item) => ({
      id: item.id,
      title: trayTitle(item),
      tooltip: item.tooltip,
      enabled: item.enabled,
      ...(item.dot ? { icon: dotBase64(item.dot), isTemplateIcon: false } : {}),
    })),
  };
}

const MENU_REFRESH_MS = 10_000;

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
 * with its `href`. The tray refreshes every 10 seconds and after each click. A failure returns
 * started:false and does not throw.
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
    const tray = new SysTray({
      menu: buildTrayMenu(items),
      debug: false,
      copyDir: options.copyDir ?? trayCopyDir(),
    });
    if (typeof tray.ready === "function") await tray.ready();
    async function refresh() {
      try {
        const next = await options.readMenu();
        if (JSON.stringify(next) === JSON.stringify(items)) return;
        items = next;
        tray.sendAction({ type: "update-menu", menu: buildTrayMenu(items) });
      } catch {
        // The worker is restarting for an update. The next refresh redraws the menu.
      }
    }
    tray.onClick(async (action) => {
      const item = clickedItem(action, items);
      if (!item || !item.enabled) return;
      if (item.href) openCustomerUrl(item.href);
      else if (item.id === AGENT_MENU_ITEM.startPause) {
        if (readControl().paused) resumeAgent();
        else pauseAgent();
      } else if (item.id === AGENT_MENU_ITEM.quit) {
        options.onQuit();
        return;
      }
      await refresh();
    });
    const timer = setInterval(refresh, MENU_REFRESH_MS);
    timer.unref?.();
    return {
      started: true,
      pid: tray.process?.pid || null,
      update: refresh,
      stop() {
        clearInterval(timer);
        tray.kill(false);
      },
    };
  } catch (err) {
    return {
      started: false,
      reason: err?.message || "tray_init_failed",
      stop() {},
      update() {},
    };
  }
}
