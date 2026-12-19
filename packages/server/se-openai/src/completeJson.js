const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";

/**
 * @param {Object} opts
 * @param {string} opts.systemPrompt
 * @param {string} opts.userPrompt
 * @param {string} opts.apiKey
 * @param {string} opts.model
 * @param {number} [opts.temperature=0]
 * @param {number} [opts.timeoutMs=120_000]
 * @param {typeof fetch} [opts.fetchFn=fetch]
 */
export async function completeOpenAiJson({
  systemPrompt,
  userPrompt,
  apiKey,
  model,
  temperature = 0,
  timeoutMs = 120_000,
  fetchFn = fetch,
}) {
  if (!apiKey?.trim()) {
    throw new Error("OpenAI API key is required");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetchFn(OPENAI_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: model.trim(),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature,
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`OpenAI API error ${resp.status}: ${errText.slice(0, 400)}`);
    }

    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content?.trim()) {
      throw new Error("OpenAI returned empty JSON content");
    }
    return content.trim();
  } finally {
    clearTimeout(timer);
  }
}
