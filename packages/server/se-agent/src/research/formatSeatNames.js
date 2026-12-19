/**
 * Seat symbols only. Scores stay out of this line; the close step owns the comparison.
 *
 * @param {Array<{ symbol?: string }|string>} board
 */
export function formatSeatNames(board = []) {
  const symbols = (Array.isArray(board) ? board : [])
    .map((row) =>
      typeof row === "string"
        ? row.trim().toUpperCase()
        : String(row?.symbol || "")
            .trim()
            .toUpperCase()
    )
    .filter(Boolean);
  if (!symbols.length) return "";
  return `SEATS (names only — compare scores only at close): ${symbols.join(", ")}.`;
}
