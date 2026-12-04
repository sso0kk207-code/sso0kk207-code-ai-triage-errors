import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { classify } from "./mock-ai.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const ALLOWED_TOPICS = new Set(["delivery", "pricing", "other"]);
const MODEL_TIMEOUT_MS = 300;

function json(response, status, body) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(body));
}

async function readRequestBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function handleTriage(request, response) {
  let payload;
  try {
    payload = JSON.parse(await readRequestBody(request));
  } catch {
    return json(response, 400, { status: "invalid_input" });
  }

  if (
    !payload ||
    typeof payload !== "object" ||
    Array.isArray(payload) ||
    typeof payload.text !== "string" ||
    payload.text.trim().length === 0
  ) {
    return json(response, 400, { status: "invalid_input" });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);

  try {
    const raw = await classify(payload.text, { signal: controller.signal });
    const result = JSON.parse(raw);

    if (
      !result ||
      typeof result !== "object" ||
      !ALLOWED_TOPICS.has(result.topic) ||
      typeof result.draft !== "string" ||
      result.draft.trim().length === 0
    ) {
      return json(response, 200, {
        status: "manual_review",
        topic: null,
        draft: null,
      });
    }

    return json(response, 200, {
      status: "ready",
      topic: result.topic,
      draft: result.draft.trim(),
    });
  } catch {
    return json(response, 200, {
      status: "manual_review",
      topic: null,
      draft: null,
    });
  } finally {
    clearTimeout(timeout);
  }
}

const server = createServer(async (request, response) => {
  const pathname = new URL(request.url, "http://localhost").pathname;

  if (request.method === "GET" && pathname === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  if (request.method !== "POST" || pathname !== "/api/triage") {
    return json(response, 404, { status: "not_found" });
  }

  await handleTriage(request, response);
});

server.listen(Number(process.env.PORT || 3000), "127.0.0.1");
