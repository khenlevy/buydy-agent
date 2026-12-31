// Single job: POST a chat request to the model server and wait as long as the caller allows.
// Global fetch gives up when no response headers arrive in 300 s, and Ollama sends them only after
// it has loaded the model and read the whole prompt. `node:http` has no such limit, so the caller's
// own timeout (its abort signal) is the only one.
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";

/**
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string, string>, body?: string, signal?: AbortSignal }} init
 * @returns {Promise<Response>}
 */
export function chatPost(
  url,
  { method = "POST", headers = {}, body = "", signal } = {},
) {
  const transport = new URL(url).protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = transport.request(
      url,
      {
        method,
        headers: { ...headers, "content-length": Buffer.byteLength(body) },
        signal,
      },
      (res) =>
        resolve(new Response(Readable.toWeb(res), { status: res.statusCode })),
    );
    req.on("error", reject);
    req.end(body);
  });
}
