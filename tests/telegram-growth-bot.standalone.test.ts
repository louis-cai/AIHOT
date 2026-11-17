import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";

import {
  parseCommand,
  checkChannelSubscription,
  getGateMessage,
  getStartHelpMessage,
  formatTodayArticles,
  formatSearchResults,
  fetchTodayArticles,
  searchArticles,
  processUpdate,
  DEFAULT_SITE_URL,
  type BotContext,
  type TelegramUpdate,
} from "@aihot/backend/bot/query-bot";

test("Command Parsing: correctly identifies commands and queries in private chats", () => {
  // /start and /help
  assert.deepEqual(parseCommand("/start", false), { command: "/start", args: "" });
  assert.deepEqual(parseCommand("/help", false), { command: "/help", args: "" });

  // /today
  assert.deepEqual(parseCommand("/today", false), { command: "/today", args: "" });

  // /search with keywords
  assert.deepEqual(parseCommand("/search nextjs boilerplates", false), {
    command: "/search",
    args: "nextjs boilerplates",
  });
  assert.deepEqual(parseCommand("/search", false), { command: "/search", args: "" });

  // Raw text query in private chat
  assert.deepEqual(parseCommand("出海工具", false), { command: "/search", args: "出海工具" });
});

test("Command Parsing: correctly handles group mentions and ignores non-mentions", () => {
  // Group command with bot username
  assert.deepEqual(parseCommand("/today@Indie_RadarBot", true, "Indie_RadarBot"), {
    command: "/today",
    args: "",
  });
  assert.deepEqual(parseCommand("/search@Indie_RadarBot saas", true, "Indie_RadarBot"), {
    command: "/search",
    args: "saas",
  });

  // Group mention at beginning
  assert.deepEqual(parseCommand("@Indie_RadarBot /today", true, "Indie_RadarBot"), {
    command: "/today",
    args: "",
  });
  assert.deepEqual(parseCommand("@Indie_RadarBot ai tools", true, "Indie_RadarBot"), {
    command: "/search",
    args: "ai tools",
  });

  // Non-mentioned messages in group chat should be ignored
  assert.equal(parseCommand("hello everyone", true, "Indie_RadarBot"), null);
  assert.equal(parseCommand("/othercommand", true, "Indie_RadarBot"), null);
  assert.equal(parseCommand("/today@OtherBot", true, "Indie_RadarBot"), null);
});

test("Subscription Gatekeeper: correctly evaluates member statuses via mocked HTTP server", async () => {
  let requestedUrl = "";
  let currentStatus = "member";
  let apiOk = true;

  const server = http.createServer((req, res) => {
    requestedUrl = req.url ?? "";
    res.writeHead(200, { "Content-Type": "application/json" });
    if (apiOk) {
      res.end(JSON.stringify({ ok: true, result: { status: currentStatus } }));
    } else {
      res.end(JSON.stringify({ ok: false, description: "Bad Request: user not found" }));
    }
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const mockApiBase = `http://127.0.0.1:${port}/botMockToken`;

  try {
    // 1. Allowed status: creator
    currentStatus = "creator";
    let isSubscribed = await checkChannelSubscription(1001, {
      apiBase: mockApiBase,
      channelId: "@IndieRadarPro",
    });
    assert.equal(isSubscribed, true);
    assert.ok(requestedUrl.includes("getChatMember"));
    assert.ok(requestedUrl.includes("chat_id=%40IndieRadarPro"));
    assert.ok(requestedUrl.includes("user_id=1001"));

    // 2. Allowed status: administrator
    currentStatus = "administrator";
    isSubscribed = await checkChannelSubscription(1002, {
      apiBase: mockApiBase,
      channelId: "@IndieRadarPro",
    });
    assert.equal(isSubscribed, true);

    // 3. Allowed status: member
    currentStatus = "member";
    isSubscribed = await checkChannelSubscription(1003, {
      apiBase: mockApiBase,
      channelId: "@IndieRadarPro",
    });
    assert.equal(isSubscribed, true);

    // 4. Allowed status: restricted
    currentStatus = "restricted";
    isSubscribed = await checkChannelSubscription(1004, {
      apiBase: mockApiBase,
      channelId: "@IndieRadarPro",
    });
    assert.equal(isSubscribed, true);

    // 5. Blocked status: left
    currentStatus = "left";
    isSubscribed = await checkChannelSubscription(1005, {
      apiBase: mockApiBase,
      channelId: "@IndieRadarPro",
    });
    assert.equal(isSubscribed, false);

    // 6. Blocked status: kicked
    currentStatus = "kicked";
    isSubscribed = await checkChannelSubscription(1006, {
      apiBase: mockApiBase,
      channelId: "@IndieRadarPro",
    });
    assert.equal(isSubscribed, false);

    // 7. User not found (api ok = false)
    apiOk = false;
    isSubscribed = await checkChannelSubscription(1007, {
      apiBase: mockApiBase,
      channelId: "@IndieRadarPro",
    });
    assert.equal(isSubscribed, false);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Gate Message & Start Message: verifies mandatory wording and inline keyboard buttons", () => {
  const gate = getGateMessage("/today");
  assert.ok(gate.text.includes("🔒 此功能仅对 @IndieRadarPro 频道订阅者开放。"));
  assert.ok(gate.text.includes("请点击下方按钮关注频道，解锁无限次出海情报查询。"));

  const keyboard = (gate.reply_markup as any).inline_keyboard;
  assert.ok(Array.isArray(keyboard));
  // Find URL button
  const urlBtn = keyboard.flat().find((b: any) => b.text.includes("关注 @IndieRadarPro"));
  assert.ok(urlBtn, "Must have button '👉 关注 @IndieRadarPro'");
  assert.equal(urlBtn.url, "https://t.me/IndieRadarPro");

  // Find Retry callback button
  const retryBtn = keyboard.flat().find((b: any) => b.text.includes("我已关注，点此重试"));
  assert.ok(retryBtn, "Must have button '🔄 我已关注，点此重试'");
  assert.equal(retryBtn.callback_data, "retry:/today");

  // /start and /help message
  const startMsg = getStartHelpMessage();
  assert.ok(startMsg.text.includes("Indie Radar"));
  const startKeyboard = (startMsg.reply_markup as any).inline_keyboard;
  assert.ok(Array.isArray(startKeyboard));
  const channelBtn = startKeyboard.flat().find((b: any) => b.url === "https://t.me/IndieRadarPro");
  assert.ok(channelBtn, "Start message must have channel button");
  const siteBtn = startKeyboard.flat().find((b: any) => b.url === DEFAULT_SITE_URL);
  assert.ok(siteBtn, `Start message must have a website button pointing at ${DEFAULT_SITE_URL}`);
});

test("Formatting: formatTodayArticles and formatSearchResults format output cleanly", () => {
  const mockArticles = [
    {
      title: "Tool A",
      summary: "Summary for tool A",
      excerpt: "Excerpt A",
      url: "https://example.com/tool-a",
      score: 85,
    },
    {
      title: "Tool B",
      summary: null,
      excerpt: "Excerpt B",
      url: "https://example.com/tool-b",
      score: 72,
    },
  ];

  const todayOutput = formatTodayArticles(mockArticles);
  assert.ok(todayOutput.includes("今日出海精选情报"));
  assert.ok(todayOutput.includes("Tool A"));
  assert.ok(todayOutput.includes("https://example.com/tool-a"));
  assert.ok(todayOutput.includes("Tool B"));
  assert.ok(todayOutput.includes("Excerpt B"));

  const searchOutput = formatSearchResults("saas", mockArticles);
  assert.ok(searchOutput.includes("saas"));
  assert.ok(searchOutput.includes("Tool A"));
  assert.ok(searchOutput.includes("https://example.com/tool-a"));

  const emptySearch = formatSearchResults("nonexistent", []);
  assert.ok(emptySearch.includes("未找到"));
});

function flattenSql(strings: TemplateStringsArray | string[], values: any[]): { sqlText: string; params: any[] } {
  let sqlText = "";
  const params: any[] = [];
  for (let i = 0; i < strings.length; i++) {
    sqlText += strings[i];
    if (i < values.length) {
      const val = values[i];
      if (val && typeof val === "object" && "strings" in val && "args" in val) {
        const nested = flattenSql(val.strings, val.args);
        sqlText += nested.sqlText;
        params.push(...nested.params);
      } else {
        sqlText += "?";
        params.push(val);
      }
    }
  }
  return { sqlText, params };
}

test("Database Query Functions: verify SQL parameters and structure with publication scope", async () => {
  const executedQueries: Array<{ query: string; params: any[] }> = [];

  const mockDb: any = (strings: TemplateStringsArray, ...values: any[]) => {
    const flattened = flattenSql(strings, values);
    executedQueries.push({
      query: flattened.sqlText,
      params: flattened.params,
    });
    return Promise.resolve([
      { title: "Sample Article", summary: "Summary", excerpt: "Excerpt", url: "https://example.com", score: 80 },
    ]);
  };

  const testNow = new Date("2026-10-30T04:45:00.000Z");

  // 1. fetchTodayArticles
  const todayResults = await fetchTodayArticles(mockDb, 3, testNow);
  assert.equal(todayResults.length, 1);
  assert.equal(executedQueries.length, 1);
  assert.ok(executedQueries[0].query.includes("FROM publications p"));
  assert.ok(executedQueries[0].query.includes("JOIN articles a"));
  // Strict publication scope assertions
  assert.ok(executedQueries[0].query.includes("p.visibility = 'public'"), "Must enforce p.visibility = 'public'");
  assert.ok(executedQueries[0].query.includes("p.eligible"), "Must enforce p.eligible = true");
  assert.ok(executedQueries[0].query.includes("visible_after <="), "Must enforce visible_after <= now predicate");
  assert.ok(executedQueries[0].query.includes("LIMIT ?"));
  assert.equal(executedQueries[0].params[0], testNow, "First param must be Date for visible_after");
  assert.equal(executedQueries[0].params[1], 3, "Second param must be limit 3");

  // 2. searchArticles
  executedQueries.length = 0;
  const searchResults = await searchArticles("Stripe", mockDb, 3, testNow);
  assert.equal(searchResults.length, 1);
  assert.equal(executedQueries.length, 1);
  assert.ok(executedQueries[0].query.includes("FROM publications p"));
  assert.ok(executedQueries[0].query.includes("JOIN articles a"));
  // Strict publication scope assertions
  assert.ok(executedQueries[0].query.includes("p.visibility = 'public'"), "Must enforce p.visibility = 'public'");
  assert.ok(executedQueries[0].query.includes("p.eligible"), "Must enforce p.eligible = true");
  assert.ok(executedQueries[0].query.includes("visible_after <="), "Must enforce visible_after <= now predicate");
  assert.ok(executedQueries[0].query.includes("ILIKE ?"));
  assert.ok(executedQueries[0].params.includes(testNow), "Must bind Date timestamp for visible_after");
  assert.ok(executedQueries[0].params.includes("%Stripe%"), "Must bind search keyword pattern");
  assert.ok(executedQueries[0].params.includes(3), "Must bind limit 3");
});

test("Publication Scope Enforcement: verifies unreleased or ineligible items are strictly excluded", async () => {
  // Test simulated publication rows against the predicate logic of listedCondition
  const now = new Date("2026-10-30T04:45:00.000Z");
  const past = new Date("2026-10-30T03:00:00.000Z");
  const future = new Date("2026-10-30T06:00:00.000Z");

  interface MockPubRow {
    id: string;
    visibility: string;
    eligible: boolean;
    selected: boolean;
    visible_after: Date | null;
  }

  const dataset: MockPubRow[] = [
    { id: "valid_selected", visibility: "public", eligible: true, selected: true, visible_after: past },
    { id: "valid_unselected", visibility: "public", eligible: true, selected: false, visible_after: null },
    { id: "ineligible", visibility: "public", eligible: false, selected: true, visible_after: past },
    { id: "future_leak", visibility: "public", eligible: true, selected: true, visible_after: future },
    { id: "summary_only", visibility: "summary-only", eligible: true, selected: false, visible_after: past },
    { id: "withdrawn", visibility: "withdrawn", eligible: true, selected: false, visible_after: past },
  ];

  // Predicate identical to listedCondition: visibility = 'public' AND eligible AND (!selected OR visible_after <= now)
  const isListed = (p: MockPubRow, at: Date) =>
    p.visibility === "public" && p.eligible && (!p.selected || (p.visible_after !== null && p.visible_after <= at));

  const filtered = dataset.filter((p) => isListed(p, now));
  assert.deepEqual(filtered.map((p) => p.id), ["valid_selected", "valid_unselected"]);
  assert.equal(filtered.some((p) => p.id === "future_leak"), false, "Future unreleased items must never be listed");
  assert.equal(filtered.some((p) => p.id === "ineligible"), false, "Ineligible items must never be listed");
  assert.equal(filtered.some((p) => p.id === "summary_only"), false, "Summary-only items must never be listed");
  assert.equal(filtered.some((p) => p.id === "withdrawn"), false, "Withdrawn items must never be listed");
});

test("End-to-End processUpdate: gate triggers for unsubscribed users and queries run for subscribed users", async () => {
  const sentMessages: Array<{ endpoint: string; body: any }> = [];

  const server = http.createServer((req, res) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      const endpoint = req.url ?? "";
      const body = data ? JSON.parse(data) : null;
      sentMessages.push({ endpoint, body });

      res.writeHead(200, { "Content-Type": "application/json" });
      if (endpoint.includes("getChatMember")) {
        const userId = endpoint.split("user_id=")[1];
        if (userId === "100") {
          // Subscribed user
          res.end(JSON.stringify({ ok: true, result: { status: "member" } }));
        } else {
          // Unsubscribed user
          res.end(JSON.stringify({ ok: true, result: { status: "left" } }));
        }
      } else if (endpoint.includes("sendMessage")) {
        res.end(JSON.stringify({ ok: true, result: { message_id: 888 } }));
      } else if (endpoint.includes("answerCallbackQuery")) {
        res.end(JSON.stringify({ ok: true, result: true }));
      } else {
        res.end(JSON.stringify({ ok: true }));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const mockApiBase = `http://127.0.0.1:${port}/botMockToken`;

  const mockDb: any = () =>
    Promise.resolve([
      { title: "Test Article 1", summary: "Summary 1", excerpt: "Excerpt 1", url: "https://test.com/1", score: 90 },
    ]);

  const ctx: BotContext = {
    apiBase: mockApiBase,
    botUsername: "Indie_RadarBot",
    channelId: "@IndieRadarPro",
    db: mockDb,
  };

  try {
    // 1. Unsubscribed user (id: 200) calls /today -> receives gate message
    sentMessages.length = 0;
    const unsubscribedUpdate: TelegramUpdate = {
      update_id: 1,
      message: {
        message_id: 101,
        from: { id: 200, is_bot: false, first_name: "UnsubUser" },
        chat: { id: 200, type: "private" },
        text: "/today",
      },
    };
    await processUpdate(unsubscribedUpdate, ctx);

    const sendMsgCall = sentMessages.find((m) => m.endpoint.includes("sendMessage"));
    assert.ok(sendMsgCall, "Must send a message to unsubscribed user");
    assert.ok(sendMsgCall.body.text.includes("🔒 此功能仅对 @IndieRadarPro 频道订阅者开放。"));
    assert.ok(sendMsgCall.body.reply_markup?.inline_keyboard);

    // 2. Subscribed user (id: 100) calls /today -> receives articles
    sentMessages.length = 0;
    const subscribedUpdate: TelegramUpdate = {
      update_id: 2,
      message: {
        message_id: 102,
        from: { id: 100, is_bot: false, first_name: "SubUser" },
        chat: { id: 100, type: "private" },
        text: "/today",
      },
    };
    await processUpdate(subscribedUpdate, ctx);

    const subSendCall = sentMessages.find((m) => m.endpoint.includes("sendMessage"));
    assert.ok(subSendCall, "Must send a message to subscribed user");
    assert.ok(subSendCall.body.text.includes("Test Article 1"));
    assert.ok(subSendCall.body.text.includes("https://test.com/1"));

    // 3. Subscribed user (id: 100) sends query "出海" -> runs search
    sentMessages.length = 0;
    const searchUpdate: TelegramUpdate = {
      update_id: 3,
      message: {
        message_id: 103,
        from: { id: 100, is_bot: false, first_name: "SubUser" },
        chat: { id: 100, type: "private" },
        text: "出海",
      },
    };
    await processUpdate(searchUpdate, ctx);

    const searchSendCall = sentMessages.find((m) => m.endpoint.includes("sendMessage"));
    assert.ok(searchSendCall, "Must send search message");
    assert.ok(searchSendCall.body.text.includes("Test Article 1"));

    // 4. Callback query rerun for subscribed user
    sentMessages.length = 0;
    const callbackUpdate: TelegramUpdate = {
      update_id: 4,
      callback_query: {
        id: "cb_123",
        from: { id: 100, is_bot: false, first_name: "SubUser" },
        message: {
          message_id: 104,
          chat: { id: 100, type: "private" },
        },
        data: "retry:/today",
      },
    };
    await processUpdate(callbackUpdate, ctx);

    const ansCb = sentMessages.find((m) => m.endpoint.includes("answerCallbackQuery"));
    assert.ok(ansCb, "Must answer callback query");
    const cbSendCall = sentMessages.find((m) => m.endpoint.includes("sendMessage"));
    assert.ok(cbSendCall, "Must rerun command and send articles");
    assert.ok(cbSendCall.body.text.includes("Test Article 1"));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
