/**
 * Static table for pages that are not React.
 * `Table.jsx` is the sortable dashboard table. This is the same package's plain table:
 * a header row, one body row per record, and an empty row when there are none.
 */

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function classAttr(column, row, index) {
  const name =
    typeof column.className === 'function'
      ? column.className(row, index)
      : column.className;
  return name ? ` class="${esc(name)}"` : '';
}

function rowHtml(columns, row, index, rowClass) {
  const cells = columns
    .map(
      (column) =>
        `<td${classAttr(column, row, index)}>${column.html(row, index)}</td>`,
    )
    .join('\n    ');
  const name = rowClass ? rowClass(row, index) : '';
  return `<tr${name ? ` class="${esc(name)}"` : ''}>\n    ${cells}\n  </tr>`;
}

/**
 * @param {{
 *   columns: Array<{ label: string, className?: string | ((row: object, index: number) => string), html: (row: object, index: number) => string }>,
 *   rows?: object[],
 *   empty?: string,
 *   rowClass?: (row: object, index: number) => string,
 * }} table
 *   `html` returns cell markup. The caller escapes text.
 */
export function renderDataTable({
  columns,
  rows = [],
  empty = 'None yet.',
  rowClass,
}) {
  const head = columns
    .map((column) => `<th>${esc(column.label)}</th>`)
    .join('');
  const body = rows.length
    ? rows.map((row, index) => rowHtml(columns, row, index, rowClass)).join('')
    : `<tr class="empty"><td colspan="${columns.length}">${esc(empty)}</td></tr>`;
  return `<table>
      <thead><tr>${head}</tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}
