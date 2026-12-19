import metricsImport from './metrics.json' with { type: 'json' };

export const metrics = metricsImport;

/**
 * Get all metrics as an array
 * @returns {Array} Array of all metric definitions
 */
export function getMetrics() {
  return metrics;
}

/**
 * Get metrics mapped by their ID/key for quick lookup
 * @returns {Object} Object with metric IDs as keys and metric definitions as values
 */
export function getMetricsMapByType() {
  return metrics.reduce((map, metric) => {
    map[metric.id] = metric;
    map[metric.key] = metric;
    map[metric.apiField] = metric; // Also map by API field name
    map[metric.dbField] = metric; // Also map by DB field name
    return map;
  }, {});
}

/**
 * Get metrics grouped by category
 * @returns {Object} Object with categories as keys and arrays of metrics as values
 */
export function getMetricsByCategory() {
  return metrics.reduce((groups, metric) => {
    if (!groups[metric.category]) {
      groups[metric.category] = [];
    }
    groups[metric.category].push(metric);
    return groups;
  }, {});
}

/**
 * Get metrics filtered by enabled status
 * @param {boolean} enabled - Whether to get enabled (true) or disabled (false) metrics
 * @returns {Array} Array of metric definitions
 */
export function getMetricsByEnabledStatus(enabled = true) {
  return metrics.filter((metric) => metric.enabled === enabled);
}

/**
 * Get metrics filtered by priority
 * @param {number} priority - Priority level to filter by
 * @returns {Array} Array of metric definitions
 */
export function getMetricsByPriority(priority) {
  return metrics.filter((metric) => metric.priority === priority);
}

/**
 * Get metrics filtered by tags
 * @param {string|Array} tags - Tag or array of tags to filter by
 * @returns {Array} Array of metric definitions
 */
export function getMetricsByTags(tags) {
  const tagArray = Array.isArray(tags) ? tags : [tags];
  return metrics.filter((metric) =>
    tagArray.some((tag) => metric.tags.includes(tag)),
  );
}

/**
 * Get a specific metric by ID, key, API field, or DB field
 * @param {string} identifier - Metric ID, key, API field, or DB field
 * @returns {Object|null} Metric definition or null if not found
 */
export function getMetricById(identifier) {
  return (
    metrics.find(
      (metric) =>
        metric.id === identifier ||
        metric.key === identifier ||
        metric.apiField === identifier ||
        metric.dbField === identifier,
    ) || null
  );
}

/**
 * Get all dividend-related metrics
 * @returns {Array} Array of dividend metric definitions
 */
export function getDividendMetrics() {
  const groups = getMetricsByCategory();
  return groups.dividend ?? [];
}

/**
 * Get metrics sorted by priority (ascending)
 * @returns {Array} Array of metric definitions sorted by priority
 */
export function getMetricsByPriorityOrder() {
  return [...metrics].sort((a, b) => a.priority - b.priority);
}

/**
 * Get metric statistics
 * @returns {Object} Statistics about metrics
 */
export function getMetricStatistics() {
  const stats = {
    total: metrics.length,
    byCategory: {},
    byType: {},
    byEnabled: { enabled: 0, disabled: 0 },
    byDataType: {},
  };

  metrics.forEach((metric) => {
    // Count by category
    stats.byCategory[metric.category] =
      (stats.byCategory[metric.category] || 0) + 1;

    // Count by type
    stats.byType[metric.type] = (stats.byType[metric.type] || 0) + 1;

    // Count by enabled status
    stats.byEnabled[metric.enabled ? 'enabled' : 'disabled']++;

    // Count by data type
    stats.byDataType[metric.dataType] =
      (stats.byDataType[metric.dataType] || 0) + 1;
  });

  return stats;
}

/**
 * Validate metric definition
 * @param {Object} metric - Metric definition to validate
 * @returns {Object} Validation result with isValid boolean and errors array
 */
export function validateMetric(metric) {
  const errors = [];
  const required = [
    'id',
    'key',
    'label',
    'displayName',
    'description',
    'category',
    'type',
    'dataType',
    'apiField',
    'dbField',
  ];

  required.forEach((field) => {
    if (!metric[field]) {
      errors.push(`Missing required field: ${field}`);
    }
  });

  if (metric.tags && !Array.isArray(metric.tags)) {
    errors.push('Tags must be an array');
  }

  if (metric.validation && typeof metric.validation !== 'object') {
    errors.push('Validation must be an object');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Get metrics for API response (includes only essential fields)
 * @returns {Array} Array of metric definitions with essential fields only
 */
export function getMetricsForAPI() {
  return metrics.map((metric) => ({
    id: metric.id,
    key: metric.key,
    label: metric.label,
    displayName: metric.displayName,
    description: metric.description,
    category: metric.category,
    type: metric.type,
    unit: metric.unit,
    dataType: metric.dataType,
    precision: metric.precision,
    enabled: metric.enabled,
    priority: metric.priority,
    tags: metric.tags,
    apiField: metric.apiField,
    dbField: metric.dbField,
  }));
}
