import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const POPOVER_WIDTH = 256;

function DescriptionPopover({ anchorRef, open, title, onClose }) {
  const popoverRef = useRef(null);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open || !anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - POPOVER_WIDTH / 2;
    if (left + POPOVER_WIDTH > window.innerWidth - 8) {
      left = window.innerWidth - POPOVER_WIDTH - 8;
    }
    let top = rect.bottom + 6;
    const height = popoverRef.current?.offsetHeight ?? 96;
    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - height - 6);
    }
    setPosition({ top, left: Math.max(8, left) });
  }, [open, anchorRef, title]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    const onMouseDown = (event) => {
      if (
        !anchorRef.current?.contains(event.target) &&
        !popoverRef.current?.contains(event.target)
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
      ref={popoverRef}
      role="tooltip"
      data-column-description-popover
      className="fixed z-[9999] w-64 rounded-lg border border-gray-200 bg-white p-3 text-left shadow-lg dark:border-gray-600 dark:bg-gray-800"
      style={{ top: position.top, left: position.left }}
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <p className="text-xs leading-relaxed text-gray-600 dark:text-gray-300">
        {title}
      </p>
    </div>,
    document.body,
  );
}

const triggerClassName =
  'inline-flex shrink-0 cursor-help rounded-full text-slate-400 transition-colors hover:text-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-500 dark:hover:text-blue-400';

function HelpMark({ size }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

/**
 * Click-to-toggle metric description popover for table headers and pickers.
 * Use `nested` when rendered inside another button (e.g. metric picker rows).
 */
export default function ColumnDescriptionIcon({
  title,
  className = '',
  size = 14,
  nested = false,
  onPointerDown,
}) {
  const anchorRef = useRef(null);
  const [open, setOpen] = useState(false);

  if (!title) return null;

  const toggle = (event) => {
    event.stopPropagation();
    event.preventDefault();
    setOpen((current) => !current);
  };

  const sharedHandlers = {
    ref: anchorRef,
    'aria-label': title,
    'aria-expanded': open,
    'aria-haspopup': 'true',
    onClick: toggle,
    onPointerDown: (event) => {
      event.stopPropagation();
      onPointerDown?.(event);
    },
    onKeyDown: (event) => {
      event.stopPropagation();
      if (event.key === 'Enter' || event.key === ' ') {
        toggle(event);
      }
    },
    className: `${triggerClassName} ${className}`.trim(),
  };

  return (
    <>
      {nested ? (
        <span {...sharedHandlers} role="presentation">
          <HelpMark size={size} />
        </span>
      ) : (
        <button type="button" {...sharedHandlers}>
          <HelpMark size={size} />
        </button>
      )}
      <DescriptionPopover
        anchorRef={anchorRef}
        open={open}
        title={title}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
