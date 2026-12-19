import ColumnDescriptionIcon from './ColumnDescriptionIcon.jsx';
import SortableColumnHeader from './SortableColumnHeader.jsx';

/**
 * Renders a table header row with optional multi-sort on metric columns.
 */
export default function SortableTableHeaderRow({
  columns = [],
  sortInfoByKey,
  totalSortCount = 0,
  sortPriorityOptions = [],
  openPriorityField = null,
  setOpenPriorityField,
  onSort = null,
  onSortPriority = null,
  sortPriorityLabels = null,
  sortAtLimit = false,
  sortAtLimitTitle = null,
  sortOrder = null,
  stickyFirstColumn = false,
  stickyHeader = true,
  isColumnSortable = null,
  renderTrailingCell = null,
}) {
  const defaultIsSortable = (column) =>
    Boolean(onSort && column.key && column.sortable !== false);

  return (
    <tr>
      {columns.map((column, index) => {
        const sortInfo = sortInfoByKey.get(column.key);
        const sortable = isColumnSortable
          ? isColumnSortable(column, index)
          : defaultIsSortable(column);
        const stickyClass =
          stickyFirstColumn && index === 0
            ? `sticky left-0 z-30 ${stickyHeader ? 'shadow-[2px_0_4px_-2px_rgba(0,0,0,0.1)]' : ''}`
            : '';
        const headerBg = stickyHeader ? 'bg-gray-100 dark:bg-gray-700' : '';

        if (sortable) {
          return (
            <SortableColumnHeader
              key={column.key || index}
              columnKey={column.key}
              label={column.label}
              description={column.description}
              align={column.align || 'left'}
              sortable
              sortInfo={sortInfo}
              sortOrder={sortOrder}
              totalSortCount={totalSortCount}
              sortPriorityOptions={sortPriorityOptions}
              openPriorityField={openPriorityField}
              onTogglePriorityMenu={(key) =>
                setOpenPriorityField?.((current) =>
                  current === key ? null : key,
                )
              }
              onSortPriority={onSortPriority}
              onClosePriorityMenu={() => setOpenPriorityField?.(null)}
              sortPriorityLabels={sortPriorityLabels}
              sortAtLimit={sortAtLimit}
              sortAtLimitTitle={sortAtLimitTitle}
              onSort={onSort}
              headerClassName={`${headerBg} ${stickyClass}`}
            />
          );
        }

        return (
          <th
            key={column.key || index}
            scope="col"
            className={`px-4 py-3 text-${column.align || 'left'} text-xs font-medium uppercase text-gray-700 dark:text-gray-300 ${headerBg} ${stickyClass}`}
          >
            <span
              className={`inline-flex items-center justify-center gap-1 ${
                column.align === 'right' ? 'flex-row-reverse' : ''
              }`}
            >
              <span>{column.label}</span>
              {column.description ? (
                <ColumnDescriptionIcon title={column.description} />
              ) : null}
            </span>
          </th>
        );
      })}
      {renderTrailingCell?.()}
    </tr>
  );
}
