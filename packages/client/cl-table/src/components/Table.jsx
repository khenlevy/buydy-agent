import SortableTableHeaderRow from './SortableTableHeaderRow.jsx';
import { useSortableColumnHeaderState } from './SortableColumnHeader.jsx';

const Table = ({
  columns = [],
  data = [],
  getCellClassName,
  getCellValue,
  onCellClick,
  stickyFirstColumn = false,
  stickyHeader = true,
  className = '',
  loadingColumns,
  onAddColumnClick,
  sortKey = null,
  sortOrder = null,
  sorts = null,
  onSort,
  onSortPriority = null,
  sortPriorityLabels = null,
  getSortFieldLabel = null,
  sortAtLimit = false,
  sortAtLimitTitle = null,
}) => {
  const {
    openPriorityField,
    setOpenPriorityField,
    sortPriorityOptions,
    sortInfoByKey,
    totalSortCount,
  } = useSortableColumnHeaderState({
    sorts,
    sortKey,
    sortOrder,
    getSortFieldLabel,
  });

  const loadingSet =
    loadingColumns instanceof Set
      ? loadingColumns
      : new Set(loadingColumns || []);

  const bodyCellBorder =
    'border-solid border-b border-gray-200 px-4 py-3 text-sm transition-[background-color,box-shadow] duration-150 dark:border-gray-700';
  const bodyCellDefaultBg = 'bg-white dark:bg-gray-800';
  const bodyCellBase = `${bodyCellBorder} ${bodyCellDefaultBg}`;
  const bodyCellHover =
    'group-hover:bg-slate-50 group-hover:shadow-[inset_0_1px_0_0_rgb(203_213_225),inset_0_-1px_0_0_rgb(203_213_225)] dark:group-hover:bg-slate-700/50 dark:group-hover:shadow-[inset_0_1px_0_0_rgb(100_116_139),inset_0_-1px_0_0_rgb(100_116_139)]';

  /** Heatmap and similar UIs pass bg-* via getCellClassName; skip default dark cell bg. */
  const cellHasCustomBackground = (cellClassName) =>
    Boolean(cellClassName && /\bbg-/.test(cellClassName));
  const stickyFirstCell =
    'sticky left-0 z-10 font-medium text-gray-900 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] dark:text-gray-100 dark:shadow-[2px_0_4px_-2px_rgba(0,0,0,0.35)] group-hover:shadow-[inset_3px_0_0_0_rgb(59_130_246),inset_0_1px_0_0_rgb(203_213_225),inset_0_-1px_0_0_rgb(203_213_225),2px_0_4px_-2px_rgba(0,0,0,0.08)] dark:group-hover:shadow-[inset_3px_0_0_0_rgb(96_165_250),inset_0_1px_0_0_rgb(100_116_139),inset_0_-1px_0_0_rgb(100_116_139),2px_0_4px_-2px_rgba(0,0,0,0.35)]';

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
              sortOrder={sortOrder}
              stickyFirstColumn={stickyFirstColumn}
              stickyHeader={stickyHeader}
              renderTrailingCell={
                onAddColumnClick
                  ? () => (
                      <th
                        className={`px-2 py-3 text-center ${
                          stickyHeader ? 'bg-gray-100 dark:bg-gray-700' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={onAddColumnClick}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-dashed border-slate-300 text-slate-500 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-600 dark:border-slate-600 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:bg-blue-950/40 dark:hover:text-blue-400"
                          title="Add columns"
                          aria-label="Add columns"
                        >
                          +
                        </button>
                      </th>
                    )
                  : null
              }
            />
          </thead>
          <tbody>
            {data.map((row, rowIndex) => (
              <tr key={row.id || rowIndex} className="group">
                {columns.map((column, colIndex) => {
                  const value = getCellValue
                    ? getCellValue(row, column)
                    : row[column.key];
                  const cellClassName = getCellClassName
                    ? getCellClassName(row, column, value)
                    : '';
                  const isFirstColumn = stickyFirstColumn && colIndex === 0;
                  const isLoading = loadingSet.has(column.key);
                  const customBg = cellHasCustomBackground(cellClassName);
                  const tdBase = customBg ? bodyCellBorder : bodyCellBase;
                  const tdHover = customBg ? '' : bodyCellHover;

                  return (
                    <td
                      key={column.key || colIndex}
                      className={`${tdBase} ${tdHover} text-${column.align || 'left'} ${cellClassName} ${
                        isFirstColumn ? stickyFirstCell : ''
                      }`}
                      onClick={() =>
                        onCellClick && onCellClick(row, column, value)
                      }
                      title={
                        column.getTooltip
                          ? column.getTooltip(row, value)
                          : undefined
                      }
                    >
                      {isLoading ? (
                        <div
                          className="h-4 w-16 animate-pulse rounded bg-slate-200 dark:bg-slate-700"
                          aria-hidden="true"
                        />
                      ) : column.render ? (
                        column.render(value, row)
                      ) : (
                        value
                      )}
                    </td>
                  );
                })}
                {onAddColumnClick && (
                  <td
                    className={`${bodyCellBase} ${bodyCellHover} px-2`}
                    aria-hidden="true"
                  />
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.length === 0 && (
        <div className="text-center text-gray-500 dark:text-gray-400 py-8">
          No data available
        </div>
      )}
    </div>
  );
};

export default Table;
