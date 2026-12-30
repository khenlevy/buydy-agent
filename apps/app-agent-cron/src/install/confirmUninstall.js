// Single job: ask the user, in a system dialog, whether to uninstall. Cancel is the default.
import { spawnSync } from "node:child_process";

const QUESTION =
  "Uninstall the Buydy agent?\n\nThis stops the agent and the IBKR gateway and deletes the agent, its model, its settings and logs, and the tools its installer added. Open orders at IBKR are not touched.";

/**
 * @param {{ platform?: string, spawn?: typeof spawnSync }} [options]
 * @returns {boolean} true only when the user chose Uninstall
 */
export function confirmUninstall(options = {}) {
  const platform = options.platform || process.platform;
  const spawn = options.spawn || spawnSync;
  if (platform === "darwin") {
    const script = `display dialog ${JSON.stringify(QUESTION)} with title "Buydy Agent" buttons {"Cancel", "Uninstall"} default button "Cancel" cancel button "Cancel" with icon caution`;
    const res = spawn("osascript", ["-e", script], { encoding: "utf8" });
    return res.status === 0 && /button returned:Uninstall/.test(String(res.stdout));
  }
  if (platform === "win32") {
    const text = QUESTION.replace(/'/g, "''");
    const ps = `Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show('${text}', 'Buydy Agent', 'OKCancel', 'Warning', 'Cancel')`;
    const res = spawn("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" });
    return res.status === 0 && String(res.stdout).trim() === "OK";
  }
  return false;
}
