const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

/**
 * Multi-turn Anthropic Messages call with optional tools.
 * Does not run a tool loop — callers append `tool_result` messages and invoke again.
 *
 * @param {Object} opts
 * @param {string} opts.apiKey
 * @param {string} opts.model
 * @param {string} [opts.systemPrompt]
 * @param {Array<Object>} opts.messages Anthropic message list
 * @param {Array<Object>} [opts.tools] Anthropic tool definitions (`name`, `description`, `input_schema`)
 * @param {string|Object} [opts.toolChoice] `"auto"` | `"any"` | `{ type: "tool", name }`
 * @param {number} [opts.maxTokens=8192]
 * @param {number} [opts.timeoutMs=120_000]
 * @param {typeof fetch} [opts.fetchFn=fetch]
 * @returns {Promise<{
 *   id: string|null,
 *   model: string|null,
 *   stopReason: string|null,
 *   content: Array<Object>,
 *   toolUseBlocks: Array<Object>,
 *   text: string,
 *   usage: { inputTokens: number, outputTokens: number },
 * }>}
 */
export async function completeAnthropicMessages({
  apiKey,
  model,
  systemPrompt,
  messages,
  tools,
  toolChoice,
  maxTokens = 8192,
  timeoutMs = 120_000,
  fetchFn = fetch,
}) {
  if (!apiKey?.trim()) {
    throw new Error("Anthropic API key is required");
  }
  if (!model?.trim()) {
    throw new Error("Anthropic model is required");
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new Error("Anthropic messages array is required");
  }

  const body = {
    model: model.trim(),
    max_tokens: maxTokens,
    messages,
  };
  if (typeof systemPrompt === "string" && systemPrompt.trim()) {
    body.system = systemPrompt;
  }
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = tools;
  }
  if (toolChoice) {
    body.tool_choice = toolChoice;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetchFn(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "x-api-key": apiKey.trim(),
        "anthropic-version": ANTHROPIC_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Anthropic API error ${resp.status}: ${errText.slice(0, 400)}`);
    }

    const data = await resp.json();
    const content = Array.isArray(data.content) ? data.content : [];
    const toolUseBlocks = content.filter((block) => block?.type === "tool_use");
    const text = content
      .filter((block) => block?.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("\n")
      .trim();

    return {
      id: typeof data.id === "string" ? data.id : null,
      model: typeof data.model === "string" ? data.model : null,
      stopReason: typeof data.stop_reason === "string" ? data.stop_reason : null,
      content,
      toolUseBlocks,
      text,
      usage: {
        inputTokens: Number(data.usage?.input_tokens) || 0,
        outputTokens: Number(data.usage?.output_tokens) || 0,
      },
    };
  } finally {
    clearTimeout(timer);
  }
}
