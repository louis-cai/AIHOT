import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";

import {
  formatTelegramPost,
  buildTelegramPayload,
  sendTelegramPost,
  recordTelegramDelivery,
  ensureTelegramNotifyTarget,
} from "@aihot/backend/notify/telegram";
import { itemUrl } from "@aihot/backend/publication/links";

// This file exercises the real send path, and every address below is a local stub: it opens the live gate
// for itself, exactly as a deployment does with NOTIFY_LIVE=1. The default refusal is covered separately
// in tests/notify-live-gate.standalone.test.ts.
process.env.NOTIFY_LIVE = "1";

test("formatTelegramPost: correctly appends URL into text body when present", () => {
  const postWithUrl = {
    chatId: "@IndieRadarPro",
    titleZh: "Carrier-Explode 上线：解码 iPhone、Pixel 与 Galaxy 的运营商配置",
    summaryZh: "【这是什么】一个持续归档主流手机品牌 carrier settings 的工具。\n【商业逻辑】瞄准痛点。\n【技术状态】测试中。\n【体验】https://carrierexplode.com/",
    reasonZh: "作者把分散在各大手机品牌里的配置持续归档，小众痛点做成实用工具。",
    tags: ["新出海产品", "开源神器"],
    url: "https://carrierexplode.com/",
  };

  const formatted = formatTelegramPost(postWithUrl);

  // 1. Verify title and escaping
  assert.ok(formatted.includes("🚀 *Carrier-Explode 上线：解码 iPhone、Pixel 与 Galaxy 的运营商配置*"));

  // 2. Verify summary is included
  assert.ok(formatted.includes("【这是什么】一个持续归档主流手机品牌 carrier settings 的工具。"));

  // 3. Verify reason is included
  assert.ok(formatted.includes("💡 *速评*：作者把分散在各大手机品牌里的配置持续归档，小众痛点做成实用工具。"));

  // 4. Verify tags are included
  assert.ok(formatted.includes("#新出海产品 #开源神器"));

  // 5. Verify URL is cleanly appended in body
  assert.ok(
    formatted.includes("🔗 体验/源码：https://carrierexplode.com/"),
    "Message text body must contain clean link line '🔗 体验/源码：${opts.url}'"
  );

  // 6. Verify referral channel footer is always appended at the end
  assert.ok(
    formatted.includes("📡 订阅频道：@IndieRadarPro"),
    "Message text body must contain referral channel footer"
  );
  assert.ok(
    formatted.endsWith("📡 订阅频道：@IndieRadarPro"),
    "Referral channel footer must appear at the very bottom"
  );
});

test("formatTelegramPost: formats message text properly when URL is absent", () => {
  const postWithoutUrl = {
    chatId: "@IndieRadarPro",
    titleZh: "Another Tool",
    summaryZh: "A nice summary.",
    reasonZh: "Good project.",
    tags: ["工具"],
    url: null,
  };

  const formatted = formatTelegramPost(postWithoutUrl);

  assert.ok(!formatted.includes("🔗 体验/源码："), "Must not include link header when url is null");
  assert.ok(!formatted.includes("📖 完整情报："), "Must not include itemUrl header when itemUrl is absent");
  assert.ok(formatted.includes("🚀 *Another Tool*"));
  assert.ok(formatted.includes("#工具"));

  // Verify referral channel footer is appended even when URL is absent
  assert.ok(
    formatted.includes("📡 订阅频道：@IndieRadarPro"),
    "Message text body must contain referral channel footer when URL is absent"
  );
  assert.ok(
    formatted.endsWith("📡 订阅频道：@IndieRadarPro"),
    "Referral channel footer must appear at the very bottom when URL is absent"
  );
});

test("formatTelegramPost: correctly appends itemUrl line before subscription footer when present", () => {
  const postWithItemUrl = {
    chatId: "@IndieRadarPro",
    titleZh: "Carrier-Explode 上线",
    summaryZh: "【这是什么】运营商配置工具",
    reasonZh: "实用工具",
    tags: ["出海"],
    url: "https://carrierexplode.com/",
    itemUrl: itemUrl("art_123"),
  };

  const formatted = formatTelegramPost(postWithItemUrl);

  assert.ok(formatted.includes("🔗 体验/源码：https://carrierexplode.com/"));
  assert.ok(formatted.includes(`📖 完整情报：${itemUrl("art_123")}`));
  assert.ok(formatted.endsWith("📡 订阅频道：@IndieRadarPro"));

  const itemIdx = formatted.indexOf(`📖 完整情报：${itemUrl("art_123")}`);
  const footerIdx = formatted.indexOf("📡 订阅频道：@IndieRadarPro");
  assert.ok(itemIdx >= 0 && footerIdx > itemIdx, "itemUrl line must precede subscription footer");
});

test("Payload construction: Telegram payload includes reply_markup with itemUrl", () => {
  const post = {
    chatId: "@IndieRadarPro",
    titleZh: "Test Project",
    summaryZh: "Test summary",
    reasonZh: "Test reason",
    tags: ["出海"],
    url: "https://example.com/project",
    itemUrl: itemUrl("test123"),
  };

  const payload = buildTelegramPayload(post);

  assert.equal(payload.chat_id, "@IndieRadarPro");
  assert.equal(payload.parse_mode, "Markdown");
  assert.equal(payload.disable_web_page_preview, false);
  assert.ok("reply_markup" in payload, "Payload must include reply_markup when itemUrl is present");
  const replyMarkup = payload.reply_markup as { inline_keyboard: Array<Array<{ text: string; url: string }>> };
  assert.equal(replyMarkup.inline_keyboard.length, 1, "Exactly one button row");
  assert.equal(replyMarkup.inline_keyboard[0].length, 1, "Exactly one button in the row");
  assert.equal(replyMarkup.inline_keyboard[0][0].text, "🌐 完整情报与讨论");
  assert.equal(replyMarkup.inline_keyboard[0][0].url, itemUrl("test123"));
});

test("Payload construction: Telegram payload without itemUrl does NOT include reply_markup", () => {
  const post = {
    chatId: "@IndieRadarPro",
    titleZh: "Test Project",
    summaryZh: "Test summary",
    reasonZh: "Test reason",
    tags: ["出海"],
    url: "https://example.com/project",
  };

  const payload = buildTelegramPayload(post);

  assert.equal(payload.chat_id, "@IndieRadarPro");
  assert.equal(payload.parse_mode, "Markdown");
  assert.equal(payload.disable_web_page_preview, false);
  assert.ok(
    !("reply_markup" in payload),
    "Payload must NOT include reply_markup when itemUrl is absent"
  );
  assert.equal(payload.reply_markup, undefined);
});

test("External calls: sendTelegramPost sends valid payload with reply_markup to Telegram API", async () => {
  let receivedMethod = "";
  let receivedContentType = "";
  let receivedBody: any = null;

  const server = http.createServer((req, res) => {
    receivedMethod = req.method ?? "";
    receivedContentType = req.headers["content-type"] ?? "";
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      receivedBody = JSON.parse(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: { message_id: 424242 } }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const mockApiUrl = `http://127.0.0.1:${port}/botMockToken/sendMessage`;

  try {
    const postRes = await sendTelegramPost({
      chatId: "@IndieRadarPro",
      titleZh: "Carrier-Explode 上线",
      summaryZh: "【这是什么】运营商配置工具",
      reasonZh: "实用工具",
      url: "https://carrierexplode.com/",
      itemUrl: itemUrl("carrier-explode"),
      apiEndpoint: mockApiUrl,
    });

    assert.equal(postRes.ok, true, "sendTelegramPost must succeed with mock API");
    assert.equal(postRes.messageId, 424242);
    assert.equal(receivedMethod, "POST");
    assert.equal(receivedContentType, "application/json");

    assert.equal(receivedBody.chat_id, "@IndieRadarPro");
    assert.ok(receivedBody.text.includes("🔗 体验/源码：https://carrierexplode.com/"));
    assert.ok(receivedBody.text.includes(`📖 完整情报：${itemUrl("carrier-explode")}`));
    assert.ok(receivedBody.text.includes("📡 订阅频道：@IndieRadarPro"));
    assert.ok(receivedBody.text.endsWith("📡 订阅频道：@IndieRadarPro"));

    // Item page line must sit before the subscription footer
    const itemLineIdx = receivedBody.text.indexOf("📖 完整情报：");
    const footerIdx = receivedBody.text.indexOf("📡 订阅频道：@IndieRadarPro");
    assert.ok(itemLineIdx >= 0 && footerIdx > itemLineIdx, "Item page line must appear before the subscription footer");

    assert.ok("reply_markup" in receivedBody, "Transmitted request body to Telegram must include reply_markup when itemUrl is present");
    const replyMarkup = receivedBody.reply_markup as { inline_keyboard: Array<Array<{ text: string; url: string }>> };
    assert.equal(replyMarkup.inline_keyboard.length, 1, "Exactly one button row");
    assert.equal(replyMarkup.inline_keyboard[0].length, 1, "Exactly one button in the row");
    assert.equal(replyMarkup.inline_keyboard[0][0].text, "🌐 完整情报与讨论");
    assert.equal(replyMarkup.inline_keyboard[0][0].url, itemUrl("carrier-explode"));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("External calls: sendTelegramPost handles API error response gracefully", async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, description: "Bad Request: chat not found" }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const mockApiUrl = `http://127.0.0.1:${port}/botMockToken/sendMessage`;

  try {
    const postRes = await sendTelegramPost({
      chatId: "@invalid_chat",
      titleZh: "Invalid Chat Test",
      summaryZh: "Summary",
      apiEndpoint: mockApiUrl,
    });

    assert.equal(postRes.ok, false);
    assert.equal(postRes.error, "Bad Request: chat not found");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Database side-effects: verify atomic delivery and target recording for telegram-content", async () => {
  const executedQueries: Array<{ query: string; params: any[] }> = [];

  const mockDb: any = (strings: TemplateStringsArray, ...values: any[]) => {
    executedQueries.push({
      query: strings.join("?"),
      params: values,
    });
    return Promise.resolve([]);
  };

  // 1. Test ensureTelegramNotifyTarget
  await ensureTelegramNotifyTarget(mockDb);
  assert.equal(executedQueries.length, 1);
  assert.ok(executedQueries[0].query.includes("INSERT INTO notify_targets"));
  assert.ok(executedQueries[0].query.includes("telegram-content"));

  // 2. Test recordTelegramDelivery (sent)
  executedQueries.length = 0;
  const now = new Date("2026-10-15T14:00:00Z");
  await recordTelegramDelivery(
    {
      articleId: "art_tg_1",
      dedupeKey: "telegram-content:selected:article:art_tg_1",
      status: "sent",
      sentAt: now,
    },
    mockDb
  );

  assert.equal(executedQueries.length, 2);
  const targetQuery = executedQueries[0];
  const deliveryQuery = executedQueries[1];

  assert.ok(targetQuery.query.includes("INSERT INTO notify_targets"));
  assert.ok(deliveryQuery.query.includes("INSERT INTO deliveries"));
  assert.equal(deliveryQuery.params[0], "art_tg_1");
  assert.equal(deliveryQuery.params[1], "telegram-content:selected:article:art_tg_1");
  assert.equal(deliveryQuery.params[2], now);

  // 3. Test recordTelegramDelivery (skipped)
  executedQueries.length = 0;
  await recordTelegramDelivery(
    {
      articleId: "art_tg_2",
      dedupeKey: "telegram-content:selected:article:art_tg_2",
      status: "skipped",
    },
    mockDb
  );

  assert.equal(executedQueries.length, 2);
  const skippedDeliveryQuery = executedQueries[1];
  assert.ok(skippedDeliveryQuery.query.includes("INSERT INTO deliveries"));
  assert.equal(skippedDeliveryQuery.params[0], "art_tg_2");
  assert.equal(skippedDeliveryQuery.params[1], "telegram-content:selected:article:art_tg_2");
  assert.equal(skippedDeliveryQuery.params[2], "skipped");
});
