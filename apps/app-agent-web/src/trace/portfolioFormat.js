/** Text for the portfolio tab. A missing figure is a dash, never a zero. */

export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function finite(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const TWO = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

export function money(value) {
  const n = finite(value);
  return n == null ? "—" : n.toLocaleString("en-US", TWO);
}

export function shares(value) {
  const n = finite(value);
  return n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

export function pct(value) {
  const n = finite(value);
  return n == null ? "—" : `${(n * 100).toLocaleString("en-US", TWO)}%`;
}

/** Green above zero, orange below. The sign stays in the text, so color is never alone. */
export function signed(text, value) {
  const n = finite(value);
  if (n == null || n === 0) return esc(text);
  return n > 0 ? `<span class="up">+${esc(text)}</span>` : `<span class="down">${esc(text)}</span>`;
}

/** The total, or null when any row lacks the figure: a partial sum would read as the whole. */
export function fullSum(rows, key) {
  if (!rows.length || rows.some((row) => finite(row[key]) == null)) return null;
  return rows.reduce((sum, row) => sum + Number(row[key]), 0);
}
