export {
  OLLAMA_DEFAULT_MODEL,
  OLLAMA_DEFAULT_BASE_URL,
  OLLAMA_DEFAULT_NUM_CTX,
  assertLoopbackOrAllowedHost,
  resolveOllamaConfig,
  isOllamaConfigured,
} from "./config.js";
export {
  completeOllamaMessages,
  toOpenAiMessages,
  toOpenAiToolDefinitions,
  extractInlineToolCalls,
  stripThinkBlocks,
} from "./completeMessages.js";
export { checkOllamaHealth, resolveOllamaBinaryPath, ensureOllamaReady } from "./health.js";
export { unloadOllamaModel } from "./unloadModel.js";
