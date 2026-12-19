import { useMemo } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useSortableColumnHeaderState } from './SortableColumnHeader.jsx';
import SortableTableHeaderRow from './SortableTableHeaderRow.jsx';
import { useExpandedGroups } from '../hooks/useExpandedGroups.js';
import { flattenGroupedMetricRows } from '../utils/flattenGroupedMetricRows.js';
import {
  bodyCellBase,
  bodyCellBorder,
  bodyCellHoverLift,
  bodyCellHoverMetric,
  bodyCellHoverPlain,
  bodyCellTransition,
  cellHasCustomBackground,
  stickyFirstCell,
} from '../tableStyles.js';

/**
 * Two-level metric table: expandable label/group rows + child symbol rows.
 *
 * @param {object} props
 * @param {Array<{ key: string, label: React.ReactNode, align?: string, description?: string, render?: Function, getTooltip?: Function }>} props.columns
 * @param {Array<{ id: string, label?: string, subtitle?: string, children?: object[] }>} props.groups
 * @param {Set<string> | string[]} [props.expandedGroupIds]
 * @param {(ids: Set<string>) => void} [props.onExpandedGroupIdsChange]
 * @param {(group: object) => React.ReactNode} [props.renderGroupLabelCell]
 * @param {(leaf: object, ctx: { groupId: string }) => React.ReactNode} [props.renderLeafLabelCell]
 * @param {(group: object, column: object) => React.ReactNode} [props.renderGroupMetricCell]
 * @param {(leaf: object, column: object, ctx: { groupId: string }) => React.ReactNode} [props.renderLeafMetricCell]
 * @param {(row: object, column: object, value: unknown, ctx: { rowKind: string, groupId: string }) => unknown} [props.getCellValue]
 * @param {(row: object, column: object, value: unknown, ctx: { rowKind: string, groupId: string }) => string} [props.getCellClassName]
 * @param {boolean} [props.stickyFirstColumn]
 * @param {boolean} [props.stickyHeader]
 * @param {string} [props.className]
 * @param {React.ReactNode} [props.emptyState]
 * @param {(rowId: string) => (el: HTMLElement | null) => void} [props.getRowRef]
 * @param {string | null} [props.focusedRowId]
 * @param {Array<{ field: string, order: 'asc' | 'desc' }>} [props.sorts]
 * @param {(fieldKey: string, event?: Event) => void} [props.onSort]
 * @param {(fieldKey: string, targetPriority: number) => void} [props.onSortPriority]
 * @param {(fieldKey: string) => string} [props.getSortFieldLabel]
 * @param {boolean} [props.sortAtLimit]
 * @param {string} [props.sortAtLimitTitle]
 * @param {object} [props.sortPriorityLabels]
 */
export default function GroupedMetricTable({
  columns = [],
  groups = [],
  expandedGroupIds: controlledExpanded,
  onExpandedGroupIdsChange,
  renderGroupLabelCell,
  renderLeafLabelCell,
  renderGroupMetricCell,
  renderLeafMetricCell,
  getCellValue,
  getCellClassName,
  stickyFirstColumn = true,
  stickyHeader = true,
  className = '',
  emptyState = null,
  getRowRef,
  focusedRowId = null,
  sorts = null,
  onSort = null,
  onSortPriority = null,
  getSortFieldLabel = null,
  sortAtLimit = false,
  sortAtLimitTitle = null,
  sortPriorityLabels = null,
}) {
  const {
    openPriorityField,
    setOpenPriorityField,
    sortPriorityOptions,
    sortInfoByKey,
    totalSortCount,
  } = useSortableColumnHeaderState({ sorts, getSortFieldLabel });

  const { expandedGroupIds, toggleGroup, isExpanded } = useExpandedGroups({
    expandedGroupIds: controlledExpanded,
    onExpandedGroupIdsChange,
  });

  const flatRows = useMemo(
    () => flattenGroupedMetricRows(groups, expandedGroupIds),
    [groups, expandedGroupIds],
  );

  const defaultGroupLabel = (group) => (
    <button
      type="button"
      className="flex w-full items-center gap-1.5 text-left"
      onClick={() => toggleGroup(group.id)}
      aria-expanded={isExpanded(group.id)}
    >
      {isExpanded(group.id) ? (
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
      ) : (
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
      )}
      <span className="font-semibold text-slate-900 dark:text-white">
        {group.label ?? group.id}
      </span>
      {group.subtitle ? (
        <span className="text-xs font-normal text-slate-400">
          ({group.subtitle})
        </span>
      ) : null}
    </button>
  );

  return (
    <div className={`bg-white dark:bg-gray-800 rounded-lg shadow ${className}`}>
      <div className="overflow-x-auto">
        <table className="min-w-full border-separate border-spacing-0">
          <thead
            className={`bg-gray-100 dark:bg-gray-700 ${
              stickyHeader
                ? 'sticky top-0 z-20 shadow-[0_2px_4px_-2px_rgba(0,0,0,0.1)] dark:shadow-[0_2px_4px_-2px_rgba(0,0,0,0.3)]'
                : ''
            }`}
          >
            <SortableTableHeaderRow
              columns={columns}
              sortInfoByKey={sortInfoByKey}
              totalSortCount={totalSortCount}
              sortPriorityOptions={sortPriorityOptions}
              openPriorityField={openPriorityField}
              setOpenPriorityField={setOpenPriorityField}
              onSort={onSort}
              onSortPriority={onSortPriority}
              sortPriorityLabels={sortPriorityLabels}
              sortAtLimit={sortAtLimit}
              sortAtLimitTitle={sortAtLimitTitle}
              stickyFirstColumn={stickyFirstColumn}
              stickyHeader={stickyHeader}
              isColumnSortable={(column) =>
                Boolean(
                  onSort &&
                    column.key &&
                    column.key !== 'label' &&
                    column.sortable !== false,
                )
              }
            />
          </thead>
          <tbody>
            {flatRows.map(({ rowKind, groupId, row }) => {
              const rowId = row.id ?? `${groupId}-${rowKind}`;
              const isGroup = rowKind === 'group';
              const ctx = { rowKind, groupId };
              const highlighted = focusedRowId === rowId;

              return (
                <tr
                  key={rowId}
                  ref={getRowRef?.(rowId)}
                  className={`group ${highlighted ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''}`}
                  data-row-kind={rowKind}
                >
                  {columns.map((column, colIndex) => {
                    const isFirst = stickyFirstColumn && colIndex === 0;
                    const value =
                      getCellValue?.(row, column, undefined, ctx) ??
                      row[column.key];

                    let content;
                    if (colIndex === 0) {
                      content = isGroup
                        ? (renderGroupLabelCell?.(row) ??
                          defaultGroupLabel(row))
                        : (renderLeafLabelCell?.(row, { groupId }) ?? value);
                    } else if (isGroup) {
                      content =
                        renderGroupMetricCell?.(row, column) ??
                        (column.render ? column.render(value, row) : value);
                    } else {
                      content =
                        renderLeafMetricCell?.(row, column, { groupId }) ??
                        (column.render ? column.render(value, row) : value);
                    }

                    const cellClassName =
                      getCellClassName?.(row, column, value, ctx) ?? '';
                    const customBg = cellHasCustomBackground(cellClassName);
                    const tdBase = customBg
                      ? `${bodyCellBorder} ${bodyCellTransition}`
                      : `${bodyCellBase} ${bodyCellTransition}`;
                    const tdHover = customBg
                      ? bodyCellHoverMetric
                      : bodyCellHoverPlain;

                    return (
                      <td
                        key={column.key || colIndex}
                        className={`${tdBase} ${tdHover} ${bodyCellHoverLift} text-${column.align || 'left'} ${cellClassName} ${
                          isFirst ? stickyFirstCell : ''
                        } ${isGroup && colIndex === 0 ? 'bg-slate-50 dark:bg-slate-800/80' : ''}`}
                        title={
                          column.getTooltip
                            ? column.getTooltip(row, value)
                            : undefined
                        }
                      >
                        {content}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {groups.length === 0 &&
        (emptyState ?? (
          <div className="py-8 text-center text-gray-500 dark:text-gray-400">
            No data available
          </div>
        ))}
    </div>
  );
}
