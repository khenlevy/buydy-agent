/**
 * Accumulate native `/api/chat` NDJSON stream chunks (or a single non-streamed JSON object
 * from unit-test stubs) into the exact same native response shape.
 * Streaming causes Ollama to send HTTP 200 headers immediately, preventing Node 22 Undici's
 * 300s `headersTimeout` from dropping slow Metal prefill + reasoning turns before 480s.
 */

function createNdjsonAccumulator() {
  let content = "";
  let thinking = "";
  const toolCalls = [];
  let lastMeta = {};

  function ingestLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    const obj = JSON.parse(trimmed);
    if (obj?.error) {
      throw new Error(`Ollama stream error: ${obj.error}`);
    }
    const msg = obj?.message;
    if (msg && typeof msg === "object") {
      if (typeof msg.content === "string" && msg.content) content += msg.content;
      if (typeof msg.thinking === "string" && msg.thinking) thinking += msg.thinking;
      if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
        toolCalls.push(...msg.tool_calls);
      }
    }
    lastMeta = obj;
  }

  function result() {
    return {
      ...lastMeta,
      message: {
        role: "assistant",
        content,
        thinking,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      },
    };
  }

  return { ingestLine, result };
}

/** @returns {Promise<boolean>} whether any non-blank line was ingested */
async function ingestReadableStream(body, ingestLine) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let sawLines = false;
  const ingest = (line) => {
    if (!line.trim()) return;
    sawLines = true;
    ingestLine(line);
  };
  // eslint-disable-next-line no-constant-condition -- stream until reader signals done
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineIdx = buffer.indexOf("\n");
    while (newlineIdx !== -1) {
      ingest(buffer.slice(0, newlineIdx));
      buffer = buffer.slice(newlineIdx + 1);
      newlineIdx = buffer.indexOf("\n");
    }
  }
  buffer += decoder.decode();
  ingest(buffer);
  return sawLines;
}

/**
 * @param {Response|{ body?: ReadableStream, text?: () => Promise<string>, json: () => Promise<Object> }} resp
 * @returns {Promise<Object>} native `/api/chat` response object
 */
export async function readNativeChatResponse(resp) {
  const acc = createNdjsonAccumulator();

  if (resp.body && typeof resp.body.getReader === "function") {
    if (await ingestReadableStream(resp.body, acc.ingestLine)) return acc.result();
  }

  if (typeof resp.text === "function") {
    const raw = await resp.text();
    const lines = raw
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length > 1) {
      for (const line of lines) acc.ingestLine(line);
      return acc.result();
    }
    if (lines.length === 1) {
      return JSON.parse(lines[0]);
    }
  }

  return resp.json();
}
