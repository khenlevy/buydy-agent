/**
 * A pill button bar for static pages. The caller names the views and which one starts on.
 */

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function viewBarStyles() {
  return `
    .view-bar { display: inline-flex; gap: 2px; padding: 3px; border: 1px solid #263140; background: #121820; border-radius: 999px; }
    .view-btn { height: 28px; padding: 0 14px; border: 0; border-radius: 999px; background: transparent; color: #8b98aa; font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
    .view-btn:hover { color: #fff; }
    .view-btn[hidden] { display: none; }
    .view-btn.on { background: #182230; color: #fff; }
  `;
}

/**
 * @param {Array<{ id: string, label: string, hidden?: boolean }>} items
 * @param {string} selected
 */
export function renderViewBar(items, selected, bar = "page") {
  const buttons = items
    .map((item) => {
      const on = item.id === selected;
      const view = bar === "page" ? ` data-view="${esc(item.id)}"` : "";
      const hidden = item.hidden ? " hidden" : "";
      return `<button type="button" class="view-btn${on ? " on" : ""}" data-choice="${esc(item.id)}"${view} aria-pressed="${on ? "true" : "false"}"${hidden}>${esc(item.label)}</button>`;
    })
    .join("");
  return `<div class="view-bar" data-bar="${esc(bar)}" role="group">${buttons}</div>`;
}
