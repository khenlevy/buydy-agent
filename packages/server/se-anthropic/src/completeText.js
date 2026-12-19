const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

/**
 * @param {Object} opts
 * @param {string} opts.systemPrompt
 * @param {string} opts.userPrompt
 * @param {string} opts.apiKey
 * @param {string} opts.model
 * @param {number} [opts.maxTokens=4096]
 * @param {number} [opts.timeoutMs=120_000]
 * @param {typeof fetch} [opts.fetchFn=fetch]
 */
export async function completeAnthropicText({
  systemPrompt,
  userPrompt,
  apiKey,
  model,
  maxTokens = 4096,
  timeoutMs = 120_000,
  fetchFn = fetch,
}) {
  if (!apiKey?.trim()) {
    throw new Error("Anthropic API key is required");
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
      body: JSON.stringify({
        model: model.trim(),
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Anthropic API error ${resp.status}: ${errText.slice(0, 400)}`);
    }

    const data = await resp.json();
    const textBlock = Array.isArray(data.content)
      ? data.content.find((block) => block.type === "text")
      : null;
    const text = textBlock?.text;
    if (!text?.trim()) {
      throw new Error("Anthropic returned empty text content");
    }
    return text.trim();
  } finally {
    clearTimeout(timer);
  }
}
