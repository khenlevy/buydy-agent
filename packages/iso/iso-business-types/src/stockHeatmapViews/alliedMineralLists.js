/** Allied-West mineral views: industry labels and issuer-name keyword lists. */

/**
 * EODHD has no Rare Earth industry. Large-cap allied names that say so
 * (Lynas LSE has a blank sector — name match is required).
 */
export const STOCK_HEATMAP_ALLIED_RARE_EARTHS_NAME_KEYWORDS = Object.freeze([
  'rare earth',
  'lynas',
  'mp materials',
  'arafura',
  'iluka',
  'critical metals',
  'neo performance',
]);

/** Copper + diversified industrial miners; names catch recyclers / lithium that sit outside those industries. */
export const STOCK_HEATMAP_ALLIED_BATTERY_METALS_INDUSTRIES = Object.freeze([
  'Copper',
  'Other Industrial Metals & Mining',
]);
export const STOCK_HEATMAP_ALLIED_BATTERY_METALS_NAME_KEYWORDS = Object.freeze([
  'umicore',
  'glencore',
  'south32',
  'albemarle',
  'syrah',
  'graphite',
  'nickel',
  'cobalt',
  'boliden',
  'teck resources',
]);
export const STOCK_HEATMAP_ALLIED_BATTERY_METALS_EXCLUDE_NAME_KEYWORDS =
  Object.freeze(['benz mining', 'ganfeng']);

/**
 * Motzfeldt-style Nb/Ta plus Ti/V. No EODHD industry — name match only.
 * Almonty is tungsten (aerospace alloy), AMG is vanadium; Chemours TiO2 skipped.
 */
export const STOCK_HEATMAP_ALLIED_STRATEGIC_MINERALS_NAME_KEYWORDS =
  Object.freeze([
    'niobium',
    'tantalum',
    'titanium',
    'vanadium',
    'almonty',
    'amg critical',
    'niocorp',
  ]);

/**
 * Kvanefjeld co-product / Greenland uranium ban comps.
 * Drop Kazatomprom (KZ issuer with DE/GB quotes is not allied West).
 */
export const STOCK_HEATMAP_ALLIED_URANIUM_INDUSTRIES = Object.freeze([
  'Uranium',
]);
export const STOCK_HEATMAP_ALLIED_URANIUM_NAME_KEYWORDS = Object.freeze([
  'cameco',
  'nexgen',
  'yellow cake',
  'energy fuels',
  'paladin',
  'uranium energy',
  'denison',
  'boss energy',
  'deep yellow',
  'enecore',
  'centrus',
]);
export const STOCK_HEATMAP_ALLIED_URANIUM_EXCLUDE_NAME_KEYWORDS = Object.freeze(
  ['kazatomprom'],
);

/** Southern/central Greenland gold + PGM analog. Not silver-only names. */
export const STOCK_HEATMAP_ALLIED_GOLD_PGM_INDUSTRIES = Object.freeze([
  'Gold',
  'Other Precious Metals & Mining',
]);
export const STOCK_HEATMAP_ALLIED_GOLD_PGM_NAME_KEYWORDS = Object.freeze([
  'platinum',
  'palladium',
  'sibanye',
  'implats',
  'stillwater',
]);
export const STOCK_HEATMAP_ALLIED_GOLD_PGM_EXCLUDE_NAME_KEYWORDS =
  Object.freeze(['brazilian rare', 'aneka tambang', 'buenaventura']);
