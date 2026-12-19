/**
 * @param {Object} spec
 * @param {string} spec.name
 * @param {string} spec.description
 * @param {Object} spec.inputSchema JSON Schema object
 * @param {(input: Record<string, unknown>, ctx: object) => Promise<unknown>} spec.execute
 */
export function createTool(spec) {
  return {
    name: spec.name,
    description: spec.description,
    input_schema: spec.inputSchema,
    execute: spec.execute,
  };
}

export function requireProviderMethod(provider, methodName) {
  if (!provider || typeof provider[methodName] !== "function") {
    const err = new Error(
      `Data provider is missing ${methodName}. Wire createDbDataProvider or createApiDataProvider.`
    );
    err.code = "PROVIDER_METHOD_MISSING";
    throw err;
  }
}
