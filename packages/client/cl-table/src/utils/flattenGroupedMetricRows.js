/**
 * @typedef {{ id: string, children?: Array<{ id: string }> }} MetricGroup
 * @typedef {{ rowKind: 'group' | 'leaf', groupId: string, row: object }} FlatRow
 */

/**
 * @param {MetricGroup[]} groups
 * @param {Set<string>} expandedGroupIds
 * @returns {FlatRow[]}
 */
export function flattenGroupedMetricRows(groups, expandedGroupIds) {
  /** @type {FlatRow[]} */
  const rows = [];
  for (const group of groups) {
    rows.push({ rowKind: 'group', groupId: group.id, row: group });
    if (expandedGroupIds.has(group.id)) {
      for (const child of group.children ?? []) {
        rows.push({ rowKind: 'leaf', groupId: group.id, row: child });
      }
    }
  }
  return rows;
}
