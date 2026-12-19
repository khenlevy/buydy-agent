import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ColumnDescriptionIcon from './ColumnDescriptionIcon.jsx';

const SORT_PRIORITY_MENU_WIDTH = 220;

function SortPriorityMenu({
  anchorRef,
  open,
  options,
  currentFieldKey,
  onSelect,
  onClose,
  labels,
}) {
  const menuRef = useRef(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open || !anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const menuHeight = menuRef.current?.offsetHeight ?? options.length * 36 + 8;
    let left = rect.left;
    if (left + SORT_PRIORITY_MENU_WIDTH > window.innerWidth - 8) {
      left = window.innerWidth - SORT_PRIORITY_MENU_WIDTH - 8;
    }
    let top = rect.bottom + 4;
    if (top + menuHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - menuHeight - 4);
    }
    setPosition({ top, left: Math.max(8, left) });
  }, [open, anchorRef, options.length]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    const onMouseDown = (event) => {
      if (
        !event.target.closest('[data-sort-priority-menu]') &&
        !anchorRef.current?.contains(event.target)
      ) {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    const closeOnViewportChange = () => onClose();
    window.addEventListener('scroll', closeOnViewportChange, true);
    window.addEventListener('resize', closeOnViewportChange);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('scroll', closeOnViewportChange, true);
      window.removeEventListener('resize', closeOnViewportChange);
    };
  }, [open, onClose, anchorRef]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      data-sort-priority-menu
      className="fixed z-[9999] min-w-[12rem] max-w-[16rem] rounded-md border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-600 dark:bg-gray-800"
      style={{
        top: position.top,
        left: position.left,
        width: SORT_PRIORITY_MENU_WIDTH,
      }}
      onClick={(event) => event.stopPropagation()}
    >
      {options.map((option) => {
        const isCurrent = option.fieldKey === currentFieldKey;
        const optionLabel =
          labels?.option?.(option.priority, option.label) ??
          `${option.priority} · ${option.label}`;
        return (
          <button
            key={option.fieldKey}
            type="button"
            role="menuitem"
            disabled={isCurrent}
            onClick={(event) => {
              event.stopPropagation();
              onSelect(currentFieldKey, option.priority);
            }}
            className={`block w-full truncate px-3 py-1.5 text-left text-xs font-medium ${
              isCurrent
                ? 'cursor-default bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                : 'text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700'
            }`}
            aria-label={
              isCurrent
                ? (labels?.current?.(option.priority) ??
                  `Current priority ${option.priority}`)
                : (labels?.moveTo?.(option.priority, option.label) ??
                  `Move to priority ${option.priority}`)
            }
          >
            {optionLabel}
            {isCurrent && labels?.currentSuffix
              ? ` ${labels.currentSuffix}`
              : isCurrent
                ? ' (current)'
                : ''}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

function SortPriorityBadge({
  fieldKey,
  priority,
  totalSorts,
  open,
  onToggle,
  onSelect,
  onClose,
  options,
  labels,
}) {
  const anchorRef = useRef(null);
  const badgeClass =
    'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-blue-100 px-1 text-[11px] font-semibold tabular-nums leading-none text-blue-700 dark:bg-blue-900/60 dark:text-blue-200';

  if (totalSorts <= 1 || !onSelect) {
    return (
      <span className={badgeClass} aria-hidden="true">
        {priority}
      </span>
    );
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        data-sort-priority-menu
        className={`${badgeClass} cursor-pointer hover:ring-2 hover:ring-blue-400/60 dark:hover:ring-blue-500/60`}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(fieldKey);
        }}
        aria-expanded={open}
        aria-haspopup="menu"
        title={labels?.menu ?? 'Change sort priority'}
      >
        {priority}
      </button>
      <SortPriorityMenu
        anchorRef={anchorRef}
        open={open}
        options={options}
        currentFieldKey={fieldKey}
        onSelect={onSelect}
        onClose={onClose}
        labels={labels}
      />
    </>
  );
}

function SortChevronUp({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M10 3a.75.75 0 01.53.22l4 4a.75.75 0 11-1.06 1.06L10 5.06 6.53 8.28a.75.75 0 01-1.06-1.06l4-4A.75.75 0 0110 3z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function SortChevronDown({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M10 17a.75.75 0 01-.53-.22l-4-4a.75.75 0 111.06-1.06L10 14.94l3.47-3.22a.75.75 0 111.06 1.06l-4 4A.75.75 0 0110 17z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function SortChevronsNeutral({ className = '' }) {
  return (
    <span
      className={`inline-flex flex-col opacity-0 group-hover/th:opacity-40 ${className}`}
      aria-hidden="true"
    >
      <SortChevronUp className="h-2.5 w-2.5 -mb-0.5" />
      <SortChevronDown className="h-2.5 w-2.5" />
    </span>
  );
}

/**
 * Shared sortable table column header (label, priority badge, direction chevrons).
 */
export default function SortableColumnHeader({
  columnKey,
  label,
  description,
  align = 'left',
  sortable = false,
  sortInfo = null,
  sortOrder = null,
  totalSortCount = 0,
  sortPriorityOptions = [],
  openPriorityField = null,
  onTogglePriorityMenu,
  onSortPriority = null,
  onClosePriorityMenu,
  sortPriorityLabels = null,
  sortAtLimit = false,
  sortAtLimitTitle = null,
  onSort,
  headerClassName = '',
}) {
  const isSorted = Boolean(sortInfo);
  const columnSortOrder = sortInfo?.order ?? sortOrder;

  return (
    <th
      scope="col"
      aria-sort={
        isSorted
          ? columnSortOrder === 'asc'
            ? 'ascending'
            : 'descending'
          : sortable
            ? 'none'
            : undefined
      }
      className={`group/th px-4 py-3 text-${align} text-xs font-medium uppercase text-gray-700 dark:text-gray-300 ${headerClassName} ${
        sortable
          ? sortAtLimit && !isSorted
            ? 'cursor-not-allowed opacity-60'
            : 'cursor-pointer select-none hover:bg-gray-200/80 dark:hover:bg-gray-600/80'
          : ''
      } ${isSorted ? 'text-blue-700 dark:text-blue-300' : ''}`}
      title={
        sortable && sortAtLimit && !isSorted
          ? sortAtLimitTitle || undefined
          : undefined
      }
      onClick={sortable ? (event) => onSort?.(columnKey, event) : undefined}
      onKeyDown={
        sortable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSort?.(columnKey, e);
              }
            }
          : undefined
      }
      tabIndex={sortable ? 0 : undefined}
    >
      <span
        className={`inline-flex items-center justify-center gap-1 ${
          align === 'right' ? 'flex-row-reverse' : ''
        }`}
      >
        <span>{label}</span>
        {description ? <ColumnDescriptionIcon title={description} /> : null}
        {isSorted && (
          <SortPriorityBadge
            fieldKey={columnKey}
            priority={sortInfo.priority}
            totalSorts={totalSortCount}
            open={openPriorityField === columnKey}
            options={sortPriorityOptions}
            onToggle={onTogglePriorityMenu}
            onSelect={
              onSortPriority
                ? (fieldKey, targetPriority) => {
                    onSortPriority(fieldKey, targetPriority);
                    onClosePriorityMenu?.();
                  }
                : null
            }
            onClose={onClosePriorityMenu}
            labels={sortPriorityLabels}
          />
        )}
        {sortable &&
          (isSorted ? (
            columnSortOrder === 'asc' ? (
              <SortChevronUp className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            ) : (
              <SortChevronDown className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            )
          ) : (
            <SortChevronsNeutral />
          ))}
      </span>
    </th>
  );
}

export function useSortableColumnHeaderState({
  sorts = null,
  sortKey = null,
  sortOrder = null,
  getSortFieldLabel = null,
}) {
  const [openPriorityField, setOpenPriorityField] = useState(null);

  useEffect(() => {
    setOpenPriorityField(null);
  }, [sorts, sortKey]);

  const sortPriorityOptions = useMemo(() => {
    if (Array.isArray(sorts) && sorts.length > 0) {
      return sorts.map((spec, index) => ({
        priority: index + 1,
        fieldKey: spec.field,
        label: getSortFieldLabel?.(spec.field) ?? spec.field,
      }));
    }
    if (sortKey) {
      return [
        {
          priority: 1,
          fieldKey: sortKey,
          label: getSortFieldLabel?.(sortKey) ?? sortKey,
        },
      ];
    }
    return [];
  }, [sorts, sortKey, getSortFieldLabel]);

  const sortInfoByKey = useMemo(() => {
    const map = new Map();
    if (Array.isArray(sorts) && sorts.length > 0) {
      sorts.forEach((spec, index) => {
        if (spec?.field) {
          map.set(spec.field, {
            priority: index + 1,
            order: spec.order === 'asc' ? 'asc' : 'desc',
          });
        }
      });
      return map;
    }
    if (sortKey) {
      map.set(sortKey, {
        priority: 1,
        order: sortOrder === 'asc' ? 'asc' : 'desc',
      });
    }
    return map;
  }, [sorts, sortKey, sortOrder]);

  return {
    openPriorityField,
    setOpenPriorityField,
    sortPriorityOptions,
    sortInfoByKey,
    totalSortCount: sortPriorityOptions.length,
  };
}
