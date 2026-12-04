import { spawn } from "node:child_process";
import { once } from "node:events";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

const port = 43127;
const baseUrl = `http://127.0.0.1:${port}`;
let server;

before(async () => {
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL(".", import.meta.url),
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore",
  });
  await new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = async () => {
      try {
        await fetch(`${baseUrl}/`);
        resolve();
      } catch (error) {
        if (Date.now() - started > 3000) reject(error);
        else setTimeout(poll, 30);
      }
    };
    poll();
  });
});

after(() => {
  server?.kill();
});

async function triage(text) {
  return fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
}

test("invalid input is rejected with HTTP 400", async () => {
  const empty = await triage("   ");
  assert.equal(empty.status, 400);
  assert.deepEqual(await empty.json(), { status: "invalid_input" });

  for (const body of [{}, { text: 42 }, { text: null }, null]) {
    const response = await fetch(`${baseUrl}/api/triage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { status: "invalid_input" });
  }

  const malformed = await fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { status: "invalid_input" });
});

test("provider failures and invalid model output request manual review", async () => {
  for (const text of [
    "заявка [timeout]",
    "заявка [error]",
    "заявка [bad-json]",
    "заявка [bad-topic]",
    "заявка [empty-draft]",
  ]) {
    const response = await triage(text);
    assert.equal(response.status, 200, text);
    assert.deepEqual(await response.json(), {
      status: "manual_review",
      topic: null,
      draft: null,
    }, text);
  }
});

test("valid model output is returned as ready", async () => {
  const response = await triage("Вопрос по доставке");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ready",
    topic: "delivery",
    draft: "Спасибо за обращение. Уточним детали заявки.",
  });
});
