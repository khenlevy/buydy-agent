/** Shared table cell / sticky classes for @buydy/cl-table */

export const bodyCellBorder =
  'border-solid border-b border-gray-200 px-4 py-3 text-sm dark:border-gray-700';

export const bodyCellDefaultBg = 'bg-white dark:bg-gray-800';

export const bodyCellBase = `${bodyCellBorder} ${bodyCellDefaultBg}`;

export const bodyCellTransition =
  'transition-[background-color,box-shadow,filter] duration-200 ease-out';

/** Plain text cells (symbol, sector) on row hover. */
export const bodyCellHoverPlain =
  'group-hover:bg-slate-100 group-hover:shadow-[inset_0_2px_0_0_rgb(59_130_246),inset_0_-2px_0_0_rgb(59_130_246)] dark:group-hover:bg-slate-700/70 dark:group-hover:shadow-[inset_0_2px_0_0_rgb(96_165_250),inset_0_-2px_0_0_rgb(96_165_250)]';

/** Heatmap percentile cells — brighten + row band without replacing cell color. */
export const bodyCellHoverMetric =
  'group-hover:brightness-[1.1] group-hover:saturate-[1.08] dark:group-hover:brightness-[1.18] group-hover:shadow-[inset_0_2px_0_0_rgba(255,255,255,0.65),inset_0_-2px_0_0_rgba(255,255,255,0.65)] dark:group-hover:shadow-[inset_0_2px_0_0_rgba(96_165_250,0.9),inset_0_-2px_0_0_rgba(96_165_250,0.9)]';

/** @deprecated use bodyCellHoverPlain */
export const bodyCellHover = bodyCellHoverPlain;

export const bodyCellHoverLift = 'group-hover:relative group-hover:z-[1]';

export const stickyFirstCell =
  'sticky left-0 z-10 bg-white font-medium text-gray-900 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] dark:bg-gray-800 dark:text-gray-100 dark:shadow-[2px_0_4px_-2px_rgba(0,0,0,0.35)] group-hover:bg-slate-100 dark:group-hover:bg-slate-700/70 group-hover:shadow-[inset_3px_0_0_0_rgb(59_130_246),inset_0_2px_0_0_rgb(59_130_246),inset_0_-2px_0_0_rgb(59_130_246),2px_0_4px_-2px_rgba(0,0,0,0.08)] dark:group-hover:shadow-[inset_3px_0_0_0_rgb(96_165_250),inset_0_2px_0_0_rgb(96_165_250),inset_0_-2px_0_0_rgb(96_165_250),2px_0_4px_-2px_rgba(0,0,0,0.35)]';

/** @param {string | undefined} cellClassName */
export function cellHasCustomBackground(cellClassName) {
  return Boolean(cellClassName && /\bbg-/.test(cellClassName));
}
