import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  sendFeedbackToDiscord,
  DISCORD_FEEDBACK_CHANNEL_ID,
} from "@aihot/backend/notify/feedback-discord";

// Every address below is a local stub: the file opens the live gate for itself, as a deployment does.
process.env.NOTIFY_LIVE = "1";

test("sendFeedbackToDiscord skips silently when DISCORD_BOT_TOKEN is unset or empty", async () => {
  const originalToken = process.env.DISCORD_BOT_TOKEN;
  try {
    delete process.env.DISCORD_BOT_TOKEN;
    const res = await sendFeedbackToDiscord({
      id: 1,
      content: "Test feedback without token",
      email: "test@example.com",
      page_url: "https://indieradar.cc",
      created_at: new Date(),
    });
    assert.deepEqual(res, { ok: true, error: "no_token" });

    process.env.DISCORD_BOT_TOKEN = "   ";
    const resEmpty = await sendFeedbackToDiscord({
      id: 2,
      content: "Test feedback with whitespace token",
      email: null,
      page_url: null,
      created_at: new Date(),
    });
    assert.deepEqual(resEmpty, { ok: true, error: "no_token" });
  } finally {
    if (originalToken !== undefined) {
      process.env.DISCORD_BOT_TOKEN = originalToken;
    } else {
      delete process.env.DISCORD_BOT_TOKEN;
    }
  }
});

test("sendFeedbackToDiscord sends rich embed to Discord REST API with correct payload structure", async () => {
  const originalToken = process.env.DISCORD_BOT_TOKEN;
  let receivedMethod = "";
  let receivedUrl = "";
  let receivedHeaders: http.IncomingHttpHeaders = {};
  let receivedBody: any = null;

  const server = http.createServer((req, res) => {
    receivedMethod = req.method ?? "";
    receivedUrl = req.url ?? "";
    receivedHeaders = req.headers;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      try {
        receivedBody = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        receivedBody = null;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ id: "msg_12345" }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const apiBase = `http://127.0.0.1:${port}`;

  try {
    process.env.DISCORD_BOT_TOKEN = "test-mock-token-secret";
    const createdAt = new Date("2026-10-17T12:34:56.000Z");

    const result = await sendFeedbackToDiscord(
      {
        id: 42,
        content: "用户体验极佳，希望增加深色模式切换！",
        email: "indie@example.com",
        page_url: "https://indieradar.cc/feedback",
        created_at: createdAt,
      },
      { apiBase }
    );

    assert.equal(result.ok, true, "Result should be ok: true on HTTP 200");
    assert.equal(receivedMethod, "POST");
    assert.equal(receivedUrl, `/channels/${DISCORD_FEEDBACK_CHANNEL_ID}/messages`);
    assert.equal(receivedHeaders["authorization"], "Bot test-mock-token-secret");
    assert.equal(receivedHeaders["content-type"], "application/json");

    assert.ok(receivedBody, "Received body must be parsed JSON");
    assert.ok(Array.isArray(receivedBody.embeds), "embeds must be an array");
    assert.equal(receivedBody.embeds.length, 1);

    const embed = receivedBody.embeds[0];
    assert.equal(embed.title, "🔔 新反馈 #42");
    assert.equal(embed.description, "用户体验极佳，希望增加深色模式切换！");
    assert.equal(embed.color, 6514929); // Electric Indigo #6366f1
    assert.deepEqual(embed.footer, { text: "Indie Radar · 用户反馈实时推送" });
    assert.equal(embed.timestamp, "2026-10-17T12:34:56.000Z");

    assert.deepEqual(embed.fields, [
      { name: "📧 邮箱", value: "indie@example.com", inline: true },
      { name: "🔗 页面", value: "https://indieradar.cc/feedback", inline: true },
    ]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (originalToken !== undefined) {
      process.env.DISCORD_BOT_TOKEN = originalToken;
    } else {
      delete process.env.DISCORD_BOT_TOKEN;
    }
  }
});

test("sendFeedbackToDiscord truncates content longer than 2000 chars and provides fallbacks for null fields", async () => {
  const originalToken = process.env.DISCORD_BOT_TOKEN;
  let receivedBody: any = null;

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      receivedBody = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      res.writeHead(204);
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const apiBase = `http://127.0.0.1:${port}`;

  try {
    process.env.DISCORD_BOT_TOKEN = "test-mock-token";
    const longContent = "A".repeat(2500);

    const result = await sendFeedbackToDiscord(
      {
        id: 99,
        content: longContent,
        email: null,
        page_url: null,
        created_at: new Date("2026-10-17T00:00:00.000Z"),
      },
      { apiBase }
    );

    assert.equal(result.ok, true, "HTTP 204 should return ok: true");
    assert.ok(receivedBody);
    const embed = receivedBody.embeds[0];
    assert.equal(embed.description.length, 2000, "Content must be truncated to 2000 chars");
    assert.equal(embed.description, "A".repeat(2000));
    assert.deepEqual(embed.fields, [
      { name: "📧 邮箱", value: "未提供", inline: true },
      { name: "🔗 页面", value: "未提供", inline: true },
    ]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (originalToken !== undefined) {
      process.env.DISCORD_BOT_TOKEN = originalToken;
    } else {
      delete process.env.DISCORD_BOT_TOKEN;
    }
  }
});

test("sendFeedbackToDiscord returns ok: false and error body on non-200/204 response", async () => {
  const originalToken = process.env.DISCORD_BOT_TOKEN;
  const errorPayload = JSON.stringify({ message: "Invalid Form Body", code: 50035 });

  const server = http.createServer((req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(errorPayload);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const apiBase = `http://127.0.0.1:${port}`;

  try {
    process.env.DISCORD_BOT_TOKEN = "test-mock-token";
    const result = await sendFeedbackToDiscord(
      {
        id: 101,
        content: "Error case test",
        email: "bad@request",
        page_url: "https://example.com",
        created_at: new Date(),
      },
      { apiBase }
    );

    assert.equal(result.ok, false);
    assert.equal(result.error, errorPayload);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (originalToken !== undefined) {
      process.env.DISCORD_BOT_TOKEN = originalToken;
    } else {
      delete process.env.DISCORD_BOT_TOKEN;
    }
  }
});

test("submitFeedback operation wires in sendFeedbackToDiscord", () => {
  const feedbackOpsPath = path.resolve("packages/backend/src/operations/feedback.ts");
  const code = readFileSync(feedbackOpsPath, "utf8");

  assert.ok(
    code.includes('import { sendFeedbackToDiscord } from "../notify/feedback-discord'),
    "operations/feedback.ts must import sendFeedbackToDiscord from ../notify/feedback-discord.ts"
  );
  assert.ok(
    code.includes("sendFeedbackToDiscord({"),
    "operations/feedback.ts must invoke sendFeedbackToDiscord({"
  );
  assert.ok(
    code.includes('[Feedback Discord] Forward error:'),
    "operations/feedback.ts must log forward errors to console.error"
  );
});
