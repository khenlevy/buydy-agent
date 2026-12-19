import { useCallback, useMemo, useState } from 'react';

/**
 * @param {object} options
 * @param {Set<string> | string[] | undefined} [options.expandedGroupIds]
 * @param {(ids: Set<string>) => void} [options.onExpandedGroupIdsChange]
 * @param {'all' | 'none' | string[]} [options.defaultExpandedGroupIds]
 */
export function useExpandedGroups({
  expandedGroupIds: controlled,
  onExpandedGroupIdsChange,
  defaultExpandedGroupIds = 'none',
} = {}) {
  const [internal, setInternal] = useState(() => {
    if (defaultExpandedGroupIds === 'all') return new Set();
    if (defaultExpandedGroupIds === 'none') return new Set();
    return new Set(defaultExpandedGroupIds);
  });

  const isControlled = controlled != null;
  const expanded = useMemo(() => {
    if (isControlled) {
      return controlled instanceof Set ? controlled : new Set(controlled);
    }
    return internal;
  }, [isControlled, controlled, internal]);

  const setExpanded = useCallback(
    (next) => {
      const value = typeof next === 'function' ? next(expanded) : next;
      const asSet = value instanceof Set ? value : new Set(value);
      if (isControlled) {
        onExpandedGroupIdsChange?.(asSet);
      } else {
        setInternal(asSet);
        onExpandedGroupIdsChange?.(asSet);
      }
    },
    [expanded, isControlled, onExpandedGroupIdsChange],
  );

  const toggleGroup = useCallback(
    (groupId) => {
      setExpanded((prev) => {
        const base = prev instanceof Set ? prev : new Set(prev);
        const next = new Set(base);
        if (next.has(groupId)) next.delete(groupId);
        else next.add(groupId);
        return next;
      });
    },
    [setExpanded],
  );

  const isExpanded = useCallback(
    (groupId) => expanded.has(groupId),
    [expanded],
  );

  return {
    expandedGroupIds: expanded,
    setExpandedGroupIds: setExpanded,
    toggleGroup,
    isExpanded,
  };
}
