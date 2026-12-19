/**
 * Hierarchical ETF label taxonomy — single forest of label nodes linked by parentLabelId.
 * Former flat "groups" are root category labels (kind: category).
 */

/** @typedef {'category'|'computed'} EtfLabelKind */

/** Maps legacy group enum → root category label id */
export const LEGACY_GROUP_TO_ROOT_ID = {
  geography: "geography",
  assetClass: "asset-class",
  bondSubtype: "bond-type",
  sector: "sector",
  theme: "theme",
  style: "style",
  capSize: "cap-size",
  issuer: "issuer",
  index: "index-benchmark",
  strategy: "strategy",
};

/** Root category labels — no matchRules; not matched by computeEtfLabels directly */
export const ROOT_CATEGORY_LABELS = [
  { id: "geography", displayName: "Geography", parentLabelId: null, kind: "category" },
  { id: "asset-class", displayName: "Asset class", parentLabelId: null, kind: "category" },
  { id: "bond-type", displayName: "Bond type", parentLabelId: null, kind: "category" },
  { id: "sector", displayName: "Sector", parentLabelId: null, kind: "category" },
  { id: "theme", displayName: "Theme", parentLabelId: null, kind: "category" },
  { id: "style", displayName: "Style", parentLabelId: null, kind: "category" },
  { id: "cap-size", displayName: "Cap size", parentLabelId: null, kind: "category" },
  { id: "issuer", displayName: "Issuer", parentLabelId: null, kind: "category" },
  {
    id: "index-benchmark",
    displayName: "Index / benchmark",
    parentLabelId: null,
    kind: "category",
  },
  { id: "strategy", displayName: "Strategy", parentLabelId: null, kind: "category" },
];

/**
 * Bump when taxonomy shape, ancestor materialization or match rules change, so the
 * scanner relabels every stored ETF. 5: semiconductors matches the fund name;
 * options-based ignores derivative-list boilerplate.
 */
export const ETF_LABEL_TAXONOMY_VERSION = 5;

const ROOT_ORDER = ROOT_CATEGORY_LABELS.map((r) => r.id);

/**
 * @param {object} label
 * @returns {object}
 */
export function normalizeComputedLabel(label) {
  const legacyGroup = label.group;
  const parentLabelId =
    label.parentLabelId ?? (legacyGroup ? LEGACY_GROUP_TO_ROOT_ID[legacyGroup] : null) ?? null;
  const rest = { ...label };
  delete rest.group;
  return {
    ...rest,
    parentLabelId,
    kind: label.kind ?? "computed",
  };
}

/**
 * @param {object[]} computedLabels
 * @returns {object[]}
 */
export function buildFullLabelRegistry(computedLabels) {
  const normalized = computedLabels.map(normalizeComputedLabel);
  return [...ROOT_CATEGORY_LABELS, ...normalized];
}

/**
 * @param {object[]} allNodes
 */
export function buildTaxonomyIndex(allNodes) {
  /** @type {Map<string, object>} */
  const byId = new Map();
  /** @type {Map<string, string[]>} */
  const childrenById = new Map();

  for (const node of allNodes) {
    byId.set(node.id, node);
    if (!childrenById.has(node.id)) {
      childrenById.set(node.id, []);
    }
  }

  for (const node of allNodes) {
    const parentId = node.parentLabelId;
    if (parentId) {
      if (!childrenById.has(parentId)) {
        childrenById.set(parentId, []);
      }
      childrenById.get(parentId).push(node.id);
    }
  }

  for (const ids of childrenById.values()) {
    ids.sort((a, b) => a.localeCompare(b));
  }

  /** @type {Map<string, string[]>} */
  const ancestorsById = new Map();
  /** @type {Map<string, string[]>} */
  const descendantsById = new Map();

  for (const node of allNodes) {
    const ancestors = [];
    let current = node.parentLabelId;
    const seen = new Set();
    while (current && !seen.has(current)) {
      seen.add(current);
      ancestors.push(current);
      current = byId.get(current)?.parentLabelId ?? null;
    }
    ancestorsById.set(node.id, ancestors);

    const descendants = [];
    const stack = [...(childrenById.get(node.id) ?? [])];
    while (stack.length) {
      const id = stack.pop();
      descendants.push(id);
      stack.push(...(childrenById.get(id) ?? []));
    }
    descendants.sort((a, b) => a.localeCompare(b));
    descendantsById.set(node.id, descendants);
  }

  return { byId, childrenById, ancestorsById, descendantsById };
}

/**
 * @param {Map<string, object>} byId
 * @param {Map<string, string[]>} ancestorsById
 * @param {string} id
 */
export function getRootLabelId(byId, ancestorsById, id) {
  const ancestors = ancestorsById.get(id) ?? [];
  if (ancestors.length === 0) {
    return byId.get(id)?.parentLabelId == null ? id : id;
  }
  return ancestors[ancestors.length - 1];
}

/**
 * @param {string[]} matchedIds
 * @param {ReturnType<typeof buildTaxonomyIndex>} index
 * @returns {string[]}
 */
export function addAncestorClosure(matchedIds, index) {
  const set = new Set(matchedIds);
  for (const id of matchedIds) {
    for (const ancestor of index.ancestorsById.get(id) ?? []) {
      set.add(ancestor);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

/**
 * Expand label ids to include all descendant computed ids (for include filters).
 * Category nodes expand to all descendants; computed nodes expand to self + descendants.
 * @param {string[]} labelIds
 * @param {ReturnType<typeof buildTaxonomyIndex>} index
 */
export function expandLabelIdsWithDescendants(labelIds, index) {
  const set = new Set();
  for (const id of labelIds) {
    set.add(id);
    for (const desc of index.descendantsById.get(id) ?? []) {
      set.add(desc);
    }
  }
  return [...set];
}

/**
 * @param {object[]} allNodes
 * @param {ReturnType<typeof buildTaxonomyIndex>} index
 */
export function validateTaxonomy(allNodes, index) {
  const errors = [];
  const ids = new Set(allNodes.map((n) => n.id));

  for (const node of allNodes) {
    if (node.parentLabelId && !ids.has(node.parentLabelId)) {
      errors.push(`Unknown parentLabelId "${node.parentLabelId}" for label "${node.id}"`);
    }
    if (node.kind === "category" && node.matchRules?.length) {
      errors.push(`Category label "${node.id}" must not have matchRules`);
    }
    if (node.kind === "computed" && !node.matchRules?.length && node.id !== "major-index") {
      // major-index may be inferred post-match
    }
  }

  for (const node of allNodes) {
    const ancestors = index.ancestorsById.get(node.id) ?? [];
    if (ancestors.includes(node.id)) {
      errors.push(`Cycle detected for label "${node.id}"`);
    }
  }

  if (errors.length) {
    throw new Error(`Invalid ETF label taxonomy:\n${errors.join("\n")}`);
  }
}

/**
 * Build API groups[] from root categories (backward-compatible shape).
 * @param {object[]} computedNodes normalized computed labels
 * @param {ReturnType<typeof buildTaxonomyIndex>} index
 */
export function buildTaxonomyGroups(computedNodes, index) {
  /** @param {object} label */
  const entry = (label) => ({
    id: label.id,
    displayName: label.displayName,
    parentLabelId: label.parentLabelId,
    columns: label.columns ? [...label.columns] : [],
    featured: label.featured ?? false,
    popularity: label.popularity ?? 0,
    searchTerms: label.searchTerms ?? [],
  });

  return ROOT_ORDER.map((rootId) => {
    const root = index.byId.get(rootId);
    const labels = computedNodes
      .filter((l) => getRootLabelId(index.byId, index.ancestorsById, l.id) === rootId)
      .map(entry);
    return {
      id: rootId,
      displayName: root?.displayName ?? rootId,
      labels,
    };
  }).filter((g) => g.labels.length > 0);
}
