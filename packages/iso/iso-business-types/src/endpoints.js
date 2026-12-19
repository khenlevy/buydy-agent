import endpointTypesImport from './endpointTypes.json' with { type: 'json' };

export const endpointTypes = endpointTypesImport;

/**
 * Get all endpoint types as an array
 * @returns {Array} Array of all endpoint type definitions
 */
export function getEndpointTypes() {
  return endpointTypes;
}

/**
 * Get endpoint types mapped by their ID/name for quick lookup
 * @returns {Object} Object with endpoint IDs as keys and endpoint definitions as values
 */
export function getEndpointTypesMapByType() {
  return endpointTypes.reduce((map, endpoint) => {
    map[endpoint.id] = endpoint;
    map[endpoint.name] = endpoint;
    map[endpoint.path] = endpoint; // Also map by path for URL matching
    return map;
  }, {});
}

/**
 * Get endpoint types grouped by category
 * @returns {Object} Object with categories as keys and arrays of endpoints as values
 */
export function getEndpointTypesByCategory() {
  return endpointTypes.reduce((groups, endpoint) => {
    if (!groups[endpoint.category]) {
      groups[endpoint.category] = [];
    }
    groups[endpoint.category].push(endpoint);
    return groups;
  }, {});
}

/**
 * Get endpoint types filtered by enabled status
 * @param {boolean} enabled - Whether to get enabled (true) or disabled (false) endpoints
 * @returns {Array} Array of endpoint type definitions
 */
export function getEndpointTypesByEnabledStatus(enabled = true) {
  return endpointTypes.filter((endpoint) => endpoint.enabled === enabled);
}

/**
 * Get a specific endpoint type by ID, name, or path
 * @param {string} identifier - Endpoint ID, name, or path
 * @returns {Object|null} Endpoint type definition or null if not found
 */
export function getEndpointTypeById(identifier) {
  return (
    endpointTypes.find(
      (endpoint) =>
        endpoint.id === identifier ||
        endpoint.name === identifier ||
        endpoint.path === identifier,
    ) || null
  );
}

/**
 * Get endpoint type by path (for URL matching)
 * @param {string} path - API path to match
 * @returns {Object|null} Endpoint type definition or null if not found
 */
export function getEndpointTypeByPath(path) {
  return endpointTypes.find((endpoint) => endpoint.path === path) || null;
}

/**
 * Get endpoint statistics
 * @returns {Object} Statistics about endpoint types
 */
export function getEndpointTypeStatistics() {
  const stats = {
    total: endpointTypes.length,
    byCategory: {},
    byEnabled: { enabled: 0, disabled: 0 },
  };

  endpointTypes.forEach((endpoint) => {
    // Count by category
    stats.byCategory[endpoint.category] =
      (stats.byCategory[endpoint.category] || 0) + 1;

    // Count by enabled status
    stats.byEnabled[endpoint.enabled ? 'enabled' : 'disabled']++;
  });

  return stats;
}

/**
 * Validate endpoint type definition
 * @param {Object} endpoint - Endpoint type definition to validate
 * @returns {Object} Validation result with isValid boolean and errors array
 */
export function validateEndpointType(endpoint) {
  const errors = [];
  const required = [
    'id',
    'name',
    'displayName',
    'description',
    'category',
    'path',
  ];

  required.forEach((field) => {
    if (!endpoint[field]) {
      errors.push(`Missing required field: ${field}`);
    }
  });

  return {
    isValid: errors.length === 0,
    errors,
  };
}
