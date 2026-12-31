/**
 * The agent status pill (dot + label + hover detail).
 * Styles are indented to drop into the trace page stylesheet unchanged.
 */

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Tones the stylesheet colors. Anything else keeps the gray dot. */
export const STATUS_PILL_TONES = Object.freeze([
  'quiet',
  'on',
  'good',
  'wait',
  'loading',
  'bad',
]);

export function statusPillStyles() {
  return `    .agent-wrap { position: relative; display: inline-block; margin: 0; height: 28px; vertical-align: middle; }
    .agent-state { display: inline-flex; align-items: center; height: 28px; line-height: 28px; overflow: hidden; white-space: nowrap; border: 1px solid #314158; background: #182230; color: #fff; border-radius: 14px; padding: 0 12px; font-size: 13px; font-weight: 650; }
    .agent-state i { display: inline-block; width: 8px; height: 8px; margin: 0 8px 0 0; border-radius: 4px; background: #6d7b8d; flex: none; }
    .agent-state.on i, .agent-state.good i { background: #7dcea0; }
    .agent-state.on i { animation: agent-dot-blink 2.6s ease-in-out infinite; }
    .agent-state.wait i { background: #e6c07b; }
    .agent-state.bad i { background: #e07a7a; }
    .agent-state.loading i { box-sizing: border-box; width: 12px; height: 12px; border-radius: 6px; border: 2px solid #2b4a6b; border-top-color: #6cb6ff; background: none; animation: agent-dot-spin 0.9s linear infinite; }
    @keyframes agent-dot-spin { to { transform: rotate(360deg); } }
    @keyframes agent-dot-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.2; } }
    @media (prefers-reduced-motion: reduce) { .agent-state.on i, .agent-state.loading i { animation: none; } }
    .agent-tip { display: none; position: absolute; z-index: 6; top: calc(100% + 8px); right: 0; width: max-content; max-width: 340px; margin: 0; padding: 10px 12px; background: #1a2432; border: 1px solid #314158; border-radius: 12px; color: #d5deea; font-size: 13px; font-weight: 450; line-height: 1.45; text-align: left; }
    .agent-tip span { display: block; }
    .agent-tip span + span { margin-top: 6px; }
    .agent-wrap:hover .agent-tip { display: block; }
`;
}

/**
 * @param {{ tone?: string, label?: string, detail?: string, lines?: string[] }} pill
 */
export function renderStatusPill({
  tone = 'quiet',
  label = '',
  detail = '',
  lines = [],
} = {}) {
  const rows = Array.isArray(lines)
    ? lines.map((line) => String(line || '').trim()).filter(Boolean)
    : [];
  const tip = rows.length
    ? rows.map((line) => `<span>${esc(line)}</span>`).join('')
    : esc(detail);
  return `<div class="agent-wrap">
      <div class="agent-state ${esc(tone)}"><i></i>${esc(label)}</div>
      <p class="agent-tip">${tip}</p>
    </div>`;
}
