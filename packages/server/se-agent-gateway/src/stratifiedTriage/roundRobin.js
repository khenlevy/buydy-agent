// Interleave lists: every list's first item, then every list's second item, and so on.

/**
 * @template T
 * @param {T[][]} lists
 * @returns {T[]}
 */
export function roundRobin(lists) {
  const out = [];
  const width = lists.reduce((max, list) => Math.max(max, list.length), 0);
  for (let index = 0; index < width; index += 1) {
    for (const list of lists) {
      if (list[index]) out.push(list[index]);
    }
  }
  return out;
}
