import { renderStatusPill } from "@buydy/cl-status-pill";
import { renderDataTable } from "@buydy/cl-table/render";
import { AGENT_MENU_ITEM, BUYDY_TOKEN } from "@buydy/se-agent";

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Styles of the Status view, indented for the trace stylesheet. */
export function controlsStyles() {
  return `    .controls { display: grid; gap: 12px; }
    .controls[hidden] { display: none; }
    .st-card { border: 1px solid #263140; border-radius: 14px; background: #121820; padding: 12px 14px; }
    .st-card h2 { margin: 0 0 10px; }
    .st-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .st-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
    .st-metric { border: 1px solid #1f2936; border-radius: 12px; padding: 10px 12px; background: #0f151c; }
    .st-metric b { display: block; color: #fff; font-size: 18px; font-weight: 700; margin: 2px 0 6px; }
    .st-metric span { color: #8b98aa; font-size: 12px; }
    .st-bar { height: 6px; border-radius: 3px; background: #1f2936; overflow: hidden; }
    .st-bar i { display: block; height: 100%; background: #7dcea0; }
    .st-bar i.wait { background: #e6c07b; }
    .st-bar i.bad { background: #e07a7a; }
    .st-facts { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; font-size: 13px; }
    .st-facts dt { color: #8b98aa; }
    .st-facts dd { margin: 0; color: #e7edf5; }
    .controls .ctl-btn { height: 28px; padding: 0 12px; border: 1px solid #314158; border-radius: 999px; background: #182230; color: #e7edf5; font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
    .controls .ctl-btn:hover { color: #fff; border-color: #4a5d78; }
    .controls summary { cursor: pointer; color: #9aa8ba; font-size: 13px; }
    .controls table { border-collapse: collapse; width: 100%; margin-top: 8px; font-size: 12px; }
    .controls td, .controls th { border-bottom: 1px solid #263140; text-align: left; padding: 4px 6px; }
`;
}

/**
 * The Status view's slot. On a client install the local server answers `/controls` and the page
 * script fills it and shows the Status tab; on the owner's trace server both stay hidden.
 */
export function renderControlsSlot() {
  return `<section class="controls" data-controls></section>`;
}

/** Menu items the page shows as buttons. The page is the agent UI, and Quit belongs to the tray. */
const PAGE_HIDDEN = new Set([
  AGENT_MENU_ITEM.agentUi,
  AGENT_MENU_ITEM.quit,
  AGENT_MENU_ITEM.uninstall,
]);

const DOT_TONE = Object.freeze({ green: "good", blue: "loading", orange: "wait", red: "bad" });

function menuButton(item, startable) {
  if (item.dot && !item.enabled) {
    return renderStatusPill({ tone: DOT_TONE[item.dot], label: item.label, detail: item.tooltip });
  }
  if (item.id === AGENT_MENU_ITEM.startPause) {
    return `<button type="button" class="ctl-btn" data-action="${startable ? "resume" : "pause"}" title="${esc(item.tooltip)}">${esc(item.label)}</button>`;
  }
  return `<a class="ctl-btn" href="${esc(item.href)}" target="_blank" rel="noreferrer" title="${esc(item.tooltip)}">${esc(item.label)}</a>`;
}

const GB = 1024 ** 3;

function bytes(value) {
  const n = Number(value) || 0;
  if (n >= GB) return `${(n / GB).toFixed(1)} GB`;
  return `${Math.round(n / 1024 ** 2)} MB`;
}

function duration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

function bar(pct) {
  const value = Math.max(0, Math.min(100, Number(pct) || 0));
  const tone = value >= 90 ? "bad" : value >= 70 ? "wait" : "";
  return `<div class="st-bar"><i class="${tone}" style="width:${value.toFixed(0)}%"></i></div>`;
}

function metric(label, value, note, pct) {
  return `<div class="st-metric"><span>${esc(label)}</span><b>${esc(value)}</b>${pct == null ? "" : bar(pct)}<span>${esc(note)}</span></div>`;
}

function pill(ok, label, { wait = false, checking = false } = {}) {
  if (checking) return renderStatusPill({ tone: "loading", label, detail: "Checking now." });
  return renderStatusPill({ tone: ok ? "good" : wait ? "wait" : "bad", label });
}

const TOKEN_PILL = Object.freeze({
  [BUYDY_TOKEN.valid]: {
    tone: "good",
    detail: "Buydy accepted the token just now.",
  },
  [BUYDY_TOKEN.unknown]: {
    tone: "wait",
    detail: "Buydy did not answer, so it was not checked.",
  },
  [BUYDY_TOKEN.refused]: {
    tone: "bad",
    detail: "Buydy refused it. Choose Buydy Login.",
  },
  [BUYDY_TOKEN.expired]: {
    tone: "bad",
    detail: "Your 3 free months have ended. The agent places no new orders until you pay on Buydy.",
  },
  [BUYDY_TOKEN.missing]: {
    tone: "bad",
    detail: "No token is saved. Choose Buydy Login.",
  },
});

/**
 * First-run steps, shown above everything until done: the IBKR live account, then Buydy sign-in.
 * Empty once both are set.
 */
export function renderSetup({ menu, settings }) {
  const account = String(settings?.IBKR_ACCOUNT_ID || "").trim();
  const buydy = menu.find((item) => item.id === AGENT_MENU_ITEM.buydyLogin);
  const steps = [];
  if (!account) {
    steps.push(`<form data-account-form class="st-row">
        <label for="ibkr-account">1. Your IBKR live account</label>
        <input id="ibkr-account" name="account" autocomplete="off" placeholder="U1234567" style="width:160px">
        <button type="submit" class="ctl-btn">Save</button>
      </form>`);
  }
  if (buydy?.enabled && buydy.href) {
    steps.push(
      `<div class="st-row">${account ? "1" : "2"}. <a class="ctl-btn" href="${esc(buydy.href)}" target="_blank" rel="noreferrer">Sign in to Buydy</a></div>`
    );
  }
  if (!steps.length) return "";
  return `<div class="st-card">
    <h2>Set up</h2>
    ${steps.join("\n    ")}
    <p style="color:#8b98aa;font-size:13px;margin:8px 0 0">Use a new IBKR account with a small amount first. It stays your account: Buydy cannot sign in to it or withdraw money.</p>
    <p style="color:#8b98aa;font-size:13px;margin:8px 0 0">The trader starts by itself when both are done. Then sign in to IBKR with Broker Login.</p>
  </div>
  `;
}

/**
 * The Status view a client install shows: the agent's state and actions (the tray's menu), its
 * connections, what it costs this machine (RAM, CPU, the loaded model), and its settings.
 */
export function renderControls({
  menu,
  health,
  paused,
  startable = paused,
  updateStatus,
  settings,
  machine,
  release,
}) {
  const checking = health.checking || {};
  const buydy = menu.find((item) => item.id === AGENT_MENU_ITEM.buydyLogin);
  const buttons = menu
    .filter((item) => !PAGE_HIDDEN.has(item.id))
    .map((item) => menuButton(item, startable))
    .join("\n      ");
  const sys = machine?.system || {};
  const usedMem = (sys.totalMemBytes || 0) - (sys.freeMemBytes || 0);
  const memPct = sys.totalMemBytes ? (usedMem / sys.totalMemBytes) * 100 : 0;
  const cpuOf = (pct) => (Number(pct) || 0) / (sys.cpus || 1);
  const model = (machine?.models || [])[0];
  const loadPct = sys.cpus ? ((sys.load1 || 0) / sys.cpus) * 100 : 0;
  const rows = Object.entries(settings || {}).map(([key, value]) => ({ key, value }));
  return `${renderSetup({ menu, settings })}<div class="st-card">
    <h2>Agent</h2>
    <div class="st-row">
      ${renderStatusPill({ tone: DOT_TONE[buydy?.dot] || "wait", label: buydy?.status || "" })}
      ${buttons}
    </div>
    <dl class="st-facts" style="margin-top:10px">
      <dt>Release</dt><dd>${esc(release ? release.slice(0, 8) : "source checkout")}</dd>
      <dt>Updates</dt><dd>${esc(updateStatus?.message || "Checks every minute")}</dd>
      <dt>Page up</dt><dd>${esc(duration(machine?.serverUptimeSec))}</dd>
    </dl>
  </div>
  <div class="st-card">
    <h2>Connections</h2>
    <div class="st-row">
      ${pill(health.hostedApi, "Buydy API", { checking: checking.api })}
      ${checking.buydyToken ? pill(false, "Buydy token", { checking: true }) : renderStatusPill({ label: "Buydy token", ...(TOKEN_PILL[health.buydyToken] || TOKEN_PILL.unknown) })}
      ${pill(health.ollama, "Ollama", { checking: checking.ollama })}
      ${pill(health.ollama && health.ollamaModel, `Model ${health.model || ""}`.trim(), { checking: checking.ollama })}
      ${pill(health.ibkrGateway, "Broker gateway", { checking: checking.broker })}
      ${pill(health.ibkrLoggedIn, "Broker session", { wait: health.ibkrGateway, checking: checking.broker })}
    </div>
  </div>
  <div class="st-card">
    <h2>Resources</h2>
    <div class="st-grid">
      ${metric("System memory", `${bytes(usedMem)} / ${bytes(sys.totalMemBytes)}`, `${memPct.toFixed(0)}% used`, memPct)}
      ${metric("System load", `${(sys.load1 || 0).toFixed(2)}`, `${sys.cpus || 0} cores, up ${duration(sys.uptimeSec)}`, loadPct)}
      ${metric("Agent", bytes(machine?.agent?.rssBytes), `${cpuOf(machine?.agent?.cpuPct).toFixed(1)}% CPU, ${machine?.agent?.count || 0} processes`, cpuOf(machine?.agent?.cpuPct))}
      ${metric("Ollama", bytes(machine?.ollama?.rssBytes), `${cpuOf(machine?.ollama?.cpuPct).toFixed(1)}% CPU`, cpuOf(machine?.ollama?.cpuPct))}
      ${metric("Model in memory", model ? bytes(model.sizeBytes) : "None", model ? `${model.name}, ${bytes(model.vramBytes)} on GPU` : paused ? "Unloaded while paused" : "Loads on the next cycle", model && sys.totalMemBytes ? (model.sizeBytes / sys.totalMemBytes) * 100 : 0)}
    </div>
  </div>
  <div class="st-card">
    <details>
      <summary>Settings</summary>
      <form data-token-form>
        <input name="token" type="password" autocomplete="off" placeholder="bdy_agt_…" style="width:min(100%,420px)">
        <button type="submit" class="ctl-btn">Save token</button>
      </form>
      ${renderDataTable({
        columns: [
          { label: "Key", html: (row) => esc(row.key) },
          { label: "Value", html: (row) => esc(row.value) },
        ],
        rows,
      })}
    </details>
  </div>`;
}

/**
 * Page script for the controls strip, indented for the trace page `<script>`. A 404 from
 * `/controls` (the owner's trace server) leaves the strip hidden.
 */
export const CONTROLS_CLIENT_SCRIPT = `async function refreshControls() {
      const slot = document.querySelector('[data-controls]');
      if (!slot || document.hidden) return;
      if (slot.contains(document.activeElement) || slot.querySelector('details[open]')) return;
      try {
        const res = await fetch('/controls', { cache: 'no-store' });
        if (!res.ok) return;
        slot.innerHTML = await res.text();
        document.querySelectorAll('.view-bar [data-view="status"]').forEach((btn) => { btn.hidden = false; });
      } catch (e) {}
    }
    document.body.addEventListener('click', async (event) => {
      const btn = event.target.closest && event.target.closest('[data-controls] [data-action]');
      if (!btn) return;
      await fetch('/api/control', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: btn.dataset.action }),
      });
      refreshControls();
    });
    document.body.addEventListener('submit', async (event) => {
      const account = event.target.closest && event.target.closest('[data-account-form]');
      if (!account) return;
      event.preventDefault();
      const res = await fetch('/api/settings/ibkr-account', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ account: account.account.value }),
      });
      const body = await res.json();
      if (!res.ok) alert(body.error || 'Account refused');
      account.account.blur();
      refreshControls();
    });
    document.body.addEventListener('submit', async (event) => {
      const form = event.target.closest && event.target.closest('[data-token-form]');
      if (!form) return;
      event.preventDefault();
      const res = await fetch('/api/settings/token', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: form.token.value }),
      });
      const body = await res.json();
      alert(res.ok ? 'Token saved' : body.error || 'Token refused');
      form.closest('details').open = false;
      refreshControls();
    });
    // While something is still loading, look again each second.
    async function controlsLoop() {
      await refreshControls();
      const loading = document.querySelector('[data-controls] .agent-state.loading');
      setTimeout(controlsLoop, loading ? 1000 : 5000);
    }
    controlsLoop();`;
