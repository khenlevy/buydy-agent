/** API read models of the static ETF label taxonomy: groups, featured labels, optional counts. */
import { ETF_LABEL_DEFINITIONS, TAXONOMY_INDEX } from "../etfLabelDefinitions.js";
import { buildTaxonomyGroups } from "../etfLabelTaxonomy.js";

const MAX_FEATURED_WITH_COUNTS = 28;

/** @param {import('../etfLabelDefinitions.js').EtfLabelDefinition} label */
function labelTaxonomyEntry(label) {
  return {
    id: label.id,
    displayName: label.displayName,
    parentLabelId: label.parentLabelId ?? null,
    columns: label.columns ? [...label.columns] : [],
    featured: label.featured ?? false,
    popularity: label.popularity ?? 0,
    searchTerms: label.searchTerms ?? [],
  };
}

const byPopularityThenName = (a, b) =>
  (b.popularity ?? 0) - (a.popularity ?? 0) || a.displayName.localeCompare(b.displayName);

function byCountThenPopularity(a, b) {
  const countDiff = (b.count ?? 0) - (a.count ?? 0);
  if (countDiff !== 0) return countDiff;
  return (b.popularity ?? 0) - (a.popularity ?? 0);
}

/** Static taxonomy for the API (without counts). */
export function getLabelTaxonomy() {
  const groups = buildTaxonomyGroups(ETF_LABEL_DEFINITIONS, TAXONOMY_INDEX);
  const featured = ETF_LABEL_DEFINITIONS.filter((l) => l.featured)
    .sort(byPopularityThenName)
    .map(labelTaxonomyEntry);

  return {
    groups,
    featured,
    totalCount: ETF_LABEL_DEFINITIONS.length,
    roots: groups.map((g) => g.id),
  };
}

/**
 * Taxonomy with per-label counts; featured = top 28 by count, then popularity.
 * @param {Record<string, number>} countByLabelId
 */
export function getLabelTaxonomyWithCounts(countByLabelId = {}) {
  const base = getLabelTaxonomy();
  const groups = base.groups.map((g) => ({
    ...g,
    labels: g.labels.map((label) => ({ ...label, count: countByLabelId[label.id] ?? 0 })),
  }));

  const featured = groups
    .flatMap((g) => g.labels.map((l) => ({ ...l, groupId: g.id, groupDisplayName: g.displayName })))
    .filter((l) => l.featured)
    .sort(byCountThenPopularity)
    .slice(0, MAX_FEATURED_WITH_COUNTS);

  return {
    groups,
    featured,
    totalCount: base.totalCount,
    roots: base.roots,
  };
}
