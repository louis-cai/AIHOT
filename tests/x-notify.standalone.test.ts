import assert from "node:assert/strict";
import http from "node:http";
import { writeFileSync, unlinkSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { after, test } from "node:test";

import {
  isChineseContent,
  extractXHandle,
  detectXAuthor,
  isValidXHandle,
  X_PLATFORM_KEYWORDS,
} from "@aihot/backend/notify/x-author";

import {
  extractOneLine,
  cleanInsight,
  formatPersonalTweet,
  formatBrandTweet,
  loadXCredentials,
  postTweetToTwitter,
  sendXPost,
  recordXDelivery,
  ensureXNotifyTargets,
  isXArticleAlreadySent,
  BUFFER_TOKEN_PATH,
  BUFFER_API_URL,
  BUFFER_CHANNELS,
  postTweetViaBuffer,
} from "@aihot/backend/notify/x";
import { mirrorToX } from "@aihot/backend/notify/selected";
import { itemUrl } from "@aihot/backend/publication/links";

// This file exercises the real send path, and every address below is a local stub: it opens the live gate
// for itself, exactly as a deployment does with NOTIFY_LIVE=1. The default refusal is covered separately
// in tests/notify-live-gate.standalone.test.ts.
process.env.NOTIFY_LIVE = "1";

test("Language detection: correctly detects Chinese content across sources and heuristics", () => {
  // 1. Source is V2EX
  assert.equal(
    isChineseContent({ source: "V2EX · 创造节点", title: "English Title Only", summary: "English Summary" }),
    true,
    "V2EX source must be detected as Chinese"
  );

  // 2. Source is NodeSeek
  assert.equal(
    isChineseContent({ source: "NodeSeek", title: "Cool Project", summary: "Check this out" }),
    true,
    "NodeSeek source must be detected as Chinese"
  );

  // 3. Language is 'zh' or 'zh-CN'
  assert.equal(
    isChineseContent({ source: "Product Hunt", language: "zh", title: "Global App", summary: "For creators" }),
    true,
    "language='zh' must be detected as Chinese"
  );
  assert.equal(
    isChineseContent({ source: "Product Hunt", language: "zh-CN", title: "Global App", summary: "For creators" }),
    true,
    "language='zh-CN' must be detected as Chinese"
  );

  // 4. Chinese char ratio > 0.15
  assert.equal(
    isChineseContent({
      source: "Product Hunt",
      language: "en",
      title: "Carrier-Explode 上线：解码 iPhone、Pixel 与 Galaxy 的运营商配置",
      summary: "一个持续归档主流手机品牌 carrier settings 的工具",
    }),
    true,
    "Chinese character ratio > 0.15 must be detected as Chinese"
  );

  // 5. English only content with Product Hunt / GitHub source
  assert.equal(
    isChineseContent({
      source: "Product Hunt",
      language: "en",
      title: "Supercharged Developer Analytics CLI",
      summary: "Monitor your deployments, latency, and throughput seamlessly from terminal.",
    }),
    false,
    "English-only content should not be marked Chinese"
  );

  // 6. Low Chinese ratio (<= 0.15)
  assert.equal(
    isChineseContent({
      source: "GitHub",
      language: "en",
      title: "A very long English title for an open source tool with many words (测试)",
      summary: "This is a comprehensive summary written completely in English to dilute the single Chinese word above.",
    }),
    false,
    "Low Chinese ratio (<= 0.15) must return false"
  );
});

test("Author X handle extraction: extracts handles across V2EX, Product Hunt, GitHub and filters keywords", () => {
  // V2EX with explicit profile link in body
  const v2exResult = detectXAuthor({
    source: "V2EX",
    author: "coder123",
    bodyText: "欢迎关注我的推特: https://x.com/v2ex_dev 交流独立开发经验",
    title: "我的出海小项目",
    summary: "一个实用的开发者小工具",
  });
  assert.equal(v2exResult.isChinese, true);
  assert.equal(v2exResult.xHandle, "v2ex_dev");
  assert.equal(v2exResult.confidence, "high");

  // V2EX with @handle in author field
  const v2exAuthorHandle = detectXAuthor({
    source: "V2EX",
    author: "@creator_cai",
    title: "独立开发实录",
    summary: "从零构建出海雷达",
  });
  assert.equal(v2exAuthorHandle.xHandle, "creator_cai");
  assert.equal(v2exAuthorHandle.confidence, "high");

  // Product Hunt with twitter link in author/maker
  const phResult = detectXAuthor({
    source: "Product Hunt",
    author: "https://twitter.com/ph_maker_pro",
    title: "Indie SaaS Boilerplate",
    summary: "Ship SaaS in days not months",
    language: "en",
  });
  assert.equal(phResult.isChinese, false);
  assert.equal(phResult.xHandle, "ph_maker_pro");
  assert.equal(phResult.confidence, "high");

  // GitHub repo with explicit x.com link in body
  const ghResult = detectXAuthor({
    source: "GitHub",
    author: "torvalds",
    url: "https://github.com/someone/project",
    bodyText: "Follow updates at https://x.com/gh_dev_hero",
    title: "Fast Markdown Parser",
    summary: "High performance parser",
  });
  assert.equal(ghResult.xHandle, "gh_dev_hero");
  assert.equal(ghResult.confidence, "high");

  // GitHub repo with @mention in body text (low confidence)
  const ghMentionResult = detectXAuthor({
    source: "GitHub",
    author: "cool-team",
    bodyText: "Created by @bob_builder in spare time",
    title: "CLI tool",
    summary: "A nice CLI",
  });
  assert.equal(ghMentionResult.xHandle, "bob_builder");
  assert.equal(ghMentionResult.confidence, "low");

  // Article URL pointing directly to an x.com post
  const xPostResult = detectXAuthor({
    source: "X/Twitter",
    url: "https://x.com/indie_hacker/status/1234567890",
    title: "Launched my app today!",
    summary: "Reached $100 MRR on first day",
  });
  assert.equal(xPostResult.xHandle, "indie_hacker");
  assert.equal(xPostResult.confidence, "high");

  // Platform keywords filtering
  for (const kw of X_PLATFORM_KEYWORDS) {
    assert.equal(isValidXHandle(kw), false, `Platform keyword '${kw}' must be invalid`);
    assert.equal(isValidXHandle(`@${kw}`), false, `Platform keyword '@${kw}' must be invalid`);
  }

  const filteredResult = detectXAuthor({
    source: "Product Hunt",
    bodyText: "Share on Twitter: https://x.com/share?text=hello and follow @IndieRadarPro or see @privacy",
    title: "App",
    summary: "Desc",
  });
  assert.equal(filteredResult.xHandle, null, "Platform keywords must not be extracted as author handle");
  assert.equal(filteredResult.confidence, null);
});

test("Regression: prevent false-positive X handle extraction on v2ex/nodeseek URLs and platform subpaths", () => {
  // 1. https://www.v2ex.com/t/1249106#reply0 must NOT extract any handle (returns xHandle: null)
  const v2exUrlResult = detectXAuthor({
    source: "V2EX",
    url: "https://www.v2ex.com/t/1249106#reply0",
    title: "V2EX Post",
    summary: "Discussion about development",
  });
  assert.equal(v2exUrlResult.xHandle, null, "v2ex.com URL must NOT extract 't' as X handle");
  assert.equal(v2exUrlResult.confidence, null);

  const v2exBodyResult = detectXAuthor({
    source: "V2EX",
    bodyText: "Visit thread at https://www.v2ex.com/t/1249106#reply0 for details",
  });
  assert.equal(v2exBodyResult.xHandle, null, "v2ex.com URL in bodyText must NOT extract 't' as X handle");
  assert.equal(v2exBodyResult.confidence, null);

  // 2. https://nodeseek.com/post-983302-1 must NOT extract any handle
  const nodeSeekResult = detectXAuthor({
    source: "NodeSeek",
    url: "https://nodeseek.com/post-983302-1",
    title: "NodeSeek Post",
    summary: "NodeSeek discussion",
  });
  assert.equal(nodeSeekResult.xHandle, null, "nodeseek.com URL must NOT extract any handle");
  assert.equal(nodeSeekResult.confidence, null);

  // 3. https://x.com/valid_user_123 must extract valid_user_123 with confidence: high
  const validXResult = detectXAuthor({
    url: "https://x.com/valid_user_123",
  });
  assert.equal(validXResult.xHandle, "valid_user_123");
  assert.equal(validXResult.confidence, "high");

  // 4. https://twitter.com/status/12345 must NOT extract status as a handle
  const statusResult = detectXAuthor({
    url: "https://twitter.com/status/12345",
  });
  assert.equal(statusResult.xHandle, null, "https://twitter.com/status/12345 must NOT extract 'status' as handle");
  assert.equal(statusResult.confidence, null);
});

test("Tweet formatting: Target A (Personal) and Target B (Brand) match specification format", () => {
  // Target A: Personal format
  const personalTweet = formatPersonalTweet({
    title: "Carrier-Explode",
    oneLine: "解码主流手机品牌的运营商配置工具",
    insight: "把分散在各大手机品牌里的配置持续归档，小众痛点做成实用工具",
    xHandle: "louis__cai",
  });

  assert.ok(
    personalTweet.includes("刷到一个国人开发者的项目，做得挺扎实："),
    "Target A must include first-person peer review header"
  );
  assert.ok(personalTweet.includes("Carrier-Explode — 解码主流手机品牌的运营商配置工具"));
  assert.ok(personalTweet.includes("亮点：把分散在各大手机品牌里的配置持续归档，小众痛点做成实用工具"));
  assert.ok(personalTweet.includes("作者 @louis__cai"));
  assert.ok(personalTweet.includes("完整测评收录在 @IndieRadarPro"));
  assert.ok(personalTweet.length <= 280, `Tweet length (${personalTweet.length}) must be <= 280`);

  // Target B: Brand format with author handle
  const brandTweetWithAuthor = formatBrandTweet({
    title: "Carrier-Explode",
    oneLine: "Decoding carrier settings for iPhone, Pixel, and Galaxy.",
    insight: "Consolidates fragmented telecom configurations into an actionable utility.",
    xHandle: "carrier_dev",
    articleId: "art_123456",
  });

  assert.ok(brandTweetWithAuthor.includes("🚨 [Indie Radar] Carrier-Explode"));
  assert.ok(brandTweetWithAuthor.includes("Decoding carrier settings for iPhone, Pixel, and Galaxy."));
  assert.ok(brandTweetWithAuthor.includes("Key takeaway: Consolidates fragmented telecom configurations into an actionable utility."));
  assert.ok(brandTweetWithAuthor.includes("Built by @carrier_dev"));
  assert.ok(brandTweetWithAuthor.includes(`🔗 Read more: ${itemUrl("art_123456")}`), "the read-more link is the site's configured item address");
  assert.ok(brandTweetWithAuthor.length <= 280, `Brand tweet length (${brandTweetWithAuthor.length}) must be <= 280`);

  // Target B: Brand format without author handle
  const brandTweetNoAuthor = formatBrandTweet({
    title: "Carrier-Explode",
    oneLine: "Decoding carrier settings for iPhone, Pixel, and Galaxy.",
    insight: "Consolidates fragmented telecom configurations into an actionable utility.",
    articleId: "art_123456",
  });
  assert.ok(!brandTweetNoAuthor.includes("Built by @"), "Must not include Built by @ if handle is missing");
  assert.ok(brandTweetNoAuthor.includes(`🔗 Read more: ${itemUrl("art_123456")}`));
});

test("Tweet length & progressive truncation: stays within 280 character limit on oversized content", () => {
  const giantTitle = "A".repeat(150);
  const giantOneLine = "B".repeat(150);
  const giantInsight = "C".repeat(200);

  const truncatedPersonal = formatPersonalTweet({
    title: giantTitle,
    oneLine: giantOneLine,
    insight: giantInsight,
    xHandle: "someone_special",
  });

  assert.ok(
    truncatedPersonal.length <= 280,
    `Personal tweet must be <= 280 chars, got ${truncatedPersonal.length}`
  );
  assert.ok(truncatedPersonal.includes("..."), "Truncated personal tweet should contain ellipsis");

  const truncatedBrand = formatBrandTweet({
    title: giantTitle,
    oneLine: giantOneLine,
    insight: giantInsight,
    xHandle: "someone_special",
    articleId: "long_article_id_999",
  });

  assert.ok(
    truncatedBrand.length <= 280,
    `Brand tweet must be <= 280 chars, got ${truncatedBrand.length}`
  );
  assert.ok(truncatedBrand.includes("..."), "Truncated brand tweet should contain ellipsis");
});

test("Credentials handling: gracefully handles missing or incomplete credentials files without throwing", async () => {
  const nonExistentPath = "/tmp/non_existent_credentials_path_12345.json";
  const missingResult = loadXCredentials(nonExistentPath);
  assert.equal(missingResult, null, "Missing credentials file must return null");

  const sendMissingResult = await sendXPost({
    articleId: "art_test",
    title: "Test Project",
    summary: "Test summary",
    personalCredentialsPath: nonExistentPath,
    brandCredentialsPath: nonExistentPath,
    bufferTokenPath: nonExistentPath,
  });

  assert.deepEqual(sendMissingResult, {
    ok: false,
    skipped: true,
    reason: "credentials_missing",
    targetKey: sendMissingResult.targetKey,
    tweetText: sendMissingResult.tweetText,
  });

  // Incomplete / corrupt credentials
  const tempDir = mkdtempSync(join(tmpdir(), "x-test-"));
  const corruptPath = join(tempDir, "corrupt.json");
  writeFileSync(corruptPath, "{ \"some_invalid_key\": 123 }");

  const corruptResult = loadXCredentials(corruptPath);
  assert.equal(corruptResult, null, "Incomplete credentials must return null");

  rmSync(tempDir, { recursive: true, force: true });
});

test("External calls: mock Twitter API v2 receives authenticated tweet post successfully", async () => {
  let receivedAuth = "";
  let receivedBody: any = null;

  const server = http.createServer((req, res) => {
    receivedAuth = req.headers.authorization ?? "";
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      receivedBody = JSON.parse(data);
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: { id: "mock_tweet_987654321" } }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const mockApiUrl = `http://127.0.0.1:${port}/2/tweets`;

  const tempDir = mkdtempSync(join(tmpdir(), "x-ext-test-"));
  const credsPath = join(tempDir, "test_token.json");
  writeFileSync(
    credsPath,
    JSON.stringify({ bearer_token: "test_mock_bearer_token_xyz" })
  );
  const absentBufferPath = join(tempDir, "absent_buffer_token.txt");

  try {
    const postRes = await sendXPost({
      articleId: "art_ext_1",
      title: "V2EX 热门出海作品",
      summary: "【这是什么】一个为出海开发者定制的情报雷达",
      reason: "切准出海开发者痛点",
      sourceName: "V2EX",
      author: "@louis__cai",
      personalCredentialsPath: credsPath,
      brandCredentialsPath: credsPath,
      apiEndpoint: mockApiUrl,
      bufferTokenPath: absentBufferPath,
    });

    assert.equal(postRes.ok, true, "sendXPost must succeed with mock API");
    assert.equal(postRes.tweetId, "mock_tweet_987654321");
    assert.equal(postRes.targetKey, "x-personal-content");
    assert.equal(receivedAuth, "Bearer test_mock_bearer_token_xyz");
    assert.ok(receivedBody.text.includes("Carrier-Explode") || receivedBody.text.includes("V2EX 热门出海作品"));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Database side-effects: verify atomic delivery and target recording", async () => {
  const executedQueries: Array<{ query: string; params: any[] }> = [];

  // Mock SQL client acting as database driver
  const mockDb: any = (strings: TemplateStringsArray, ...values: any[]) => {
    executedQueries.push({
      query: strings.join("?"),
      params: values,
    });
    return Promise.resolve([]);
  };

  // 1. Test ensureXNotifyTargets
  await ensureXNotifyTargets(mockDb);
  assert.equal(executedQueries.length, 2);
  assert.ok(executedQueries[0].query.includes("INSERT INTO notify_targets"));
  assert.ok(executedQueries[1].query.includes("INSERT INTO notify_targets"));

  // 2. Test recordXDelivery (sent)
  executedQueries.length = 0;
  const now = new Date("2026-10-15T12:00:00Z");
  await recordXDelivery(
    {
      targetKey: "x-personal-content",
      articleId: "art_db_1",
      dedupeKey: "x-personal:selected:article:art_db_1",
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
  assert.equal(deliveryQuery.params[0], "x-personal-content");
  assert.equal(deliveryQuery.params[1], "art_db_1");
  assert.equal(deliveryQuery.params[2], "x-personal:selected:article:art_db_1");
  assert.equal(deliveryQuery.params[3], now);

  // 3. Test recordXDelivery (skipped)
  executedQueries.length = 0;
  await recordXDelivery(
    {
      targetKey: "x-brand-content",
      articleId: "art_db_2",
      dedupeKey: "x-brand:selected:article:art_db_2",
      status: "skipped",
    },
    mockDb
  );

  assert.equal(executedQueries.length, 2);
  const skippedDeliveryQuery = executedQueries[1];
  assert.ok(skippedDeliveryQuery.query.includes("INSERT INTO deliveries"));
  assert.equal(skippedDeliveryQuery.params[0], "x-brand-content");
  assert.equal(skippedDeliveryQuery.params[1], "art_db_2");
  assert.equal(skippedDeliveryQuery.params[3], "skipped");
});

test("Buffer GraphQL integration: postTweetViaBuffer sends valid GraphQL with Bearer token, correct channelId, mode: shareNow, and parses PostActionSuccess", async () => {
  let receivedAuth = "";
  let receivedContentType = "";
  let receivedBody: any = null;

  const server = http.createServer((req, res) => {
    receivedAuth = req.headers.authorization ?? "";
    receivedContentType = req.headers["content-type"] ?? "";
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      receivedBody = JSON.parse(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data: {
            createPost: {
              __typename: "PostActionSuccess",
              post: {
                id: "buf_post_success_123",
                status: "published",
                text: receivedBody?.variables?.input?.text ?? "",
              },
            },
          },
        })
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const mockBufferUrl = `http://127.0.0.1:${port}/graphql`;

  try {
    const result = await postTweetViaBuffer({
      channelId: BUFFER_CHANNELS.personal,
      text: "Test post via Buffer GraphQL",
      token: "test_buffer_token_xyz",
      apiEndpoint: mockBufferUrl,
    });

    assert.equal(result.ok, true, "postTweetViaBuffer must succeed with PostActionSuccess");
    assert.equal(result.tweetId, "buf_post_success_123");
    assert.equal(result.status, 200);

    assert.equal(receivedAuth, "Bearer test_buffer_token_xyz");
    assert.equal(receivedContentType, "application/json");

    assert.ok(receivedBody.query.includes("mutation CreatePost($input: CreatePostInput!)"));
    assert.ok(receivedBody.query.includes("PostActionSuccess"));
    assert.ok(receivedBody.query.includes("LimitReachedError"));

    assert.equal(receivedBody.variables.input.channelId, BUFFER_CHANNELS.personal);
    assert.equal(receivedBody.variables.input.text, "Test post via Buffer GraphQL");
    assert.equal(receivedBody.variables.input.mode, "shareNow");
    assert.equal(receivedBody.variables.input.schedulingType, "automatic");
    assert.equal(receivedBody.variables.input.needsApproval, false);
    assert.deepEqual(receivedBody.variables.input.assets, []);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Buffer error handling: handles LimitReachedError, non-200 HTTP, and GraphQL errors gracefully", async () => {
  let responseMode: "limit_reached" | "http_500" | "graphql_error" = "limit_reached";

  const server = http.createServer((req, res) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      if (responseMode === "limit_reached") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            data: {
              createPost: {
                __typename: "LimitReachedError",
                message: "Daily post limit reached for this channel.",
              },
            },
          })
        );
      } else if (responseMode === "http_500") {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Internal Buffer Gateway Error");
      } else if (responseMode === "graphql_error") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            errors: [{ message: "Unauthorized token scope" }],
          })
        );
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const mockBufferUrl = `http://127.0.0.1:${port}/graphql`;

  try {
    // 1. LimitReachedError
    responseMode = "limit_reached";
    const limitRes = await postTweetViaBuffer({
      channelId: BUFFER_CHANNELS.brand,
      text: "Limit test",
      token: "tok_123",
      apiEndpoint: mockBufferUrl,
    });
    assert.equal(limitRes.ok, false);
    assert.equal(limitRes.status, 200);
    assert.equal(limitRes.error, "Daily post limit reached for this channel.");

    // 2. HTTP 500 error
    responseMode = "http_500";
    const http500Res = await postTweetViaBuffer({
      channelId: BUFFER_CHANNELS.brand,
      text: "500 test",
      token: "tok_123",
      apiEndpoint: mockBufferUrl,
    });
    assert.equal(http500Res.ok, false);
    assert.equal(http500Res.status, 500);
    assert.equal(http500Res.error, "Internal Buffer Gateway Error");

    // 3. GraphQL errors
    responseMode = "graphql_error";
    const gqlErrRes = await postTweetViaBuffer({
      channelId: BUFFER_CHANNELS.brand,
      text: "gql error test",
      token: "tok_123",
      apiEndpoint: mockBufferUrl,
    });
    assert.equal(gqlErrRes.ok, false);
    assert.equal(gqlErrRes.status, 200);
    assert.equal(gqlErrRes.error, "Unauthorized token scope");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("Buffer routing via sendXPost: prioritizes Buffer and routes personal vs brand channels correctly", async () => {
  let lastChannelId = "";
  let lastText = "";

  const server = http.createServer((req, res) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      const parsed = JSON.parse(data);
      lastChannelId = parsed?.variables?.input?.channelId ?? "";
      lastText = parsed?.variables?.input?.text ?? "";
      const isPersonal = lastChannelId === BUFFER_CHANNELS.personal;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          data: {
            createPost: {
              __typename: "PostActionSuccess",
              post: {
                id: isPersonal ? "buf_personal_999" : "buf_brand_888",
                status: "published",
                text: lastText,
              },
            },
          },
        })
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as { port: number };
  const mockBufferUrl = `http://127.0.0.1:${port}/graphql`;

  const tempDir = mkdtempSync(join(tmpdir(), "x-buf-test-"));
  const bufferTokenFile = join(tempDir, "buffer_token.txt");
  writeFileSync(bufferTokenFile, "test_buffer_api_token_val\n");

  try {
    // 1. Personal routing
    const personalPostRes = await sendXPost({
      articleId: "art_buf_personal",
      title: "极简独立开发者工具",
      summary: "【这是什么】一个出海开发者的实用利器",
      reason: "切准出海开发者痛点",
      sourceName: "V2EX",
      author: "@louis__cai",
      bufferTokenPath: bufferTokenFile,
      bufferApiEndpoint: mockBufferUrl,
    });

    assert.equal(personalPostRes.ok, true);
    assert.equal(personalPostRes.targetKey, "x-personal-content");
    assert.equal(personalPostRes.tweetId, "buf_personal_999");
    assert.equal(lastChannelId, BUFFER_CHANNELS.personal);
    assert.ok(personalPostRes.tweetText.includes("作者 @louis__cai"));

    // 2. Brand routing
    const brandPostRes = await sendXPost({
      articleId: "art_buf_brand",
      title: "Indie Radar Global Utility",
      summary: "Global intelligence feed for indie hackers",
      reason: "Useful market data",
      sourceName: "Product Hunt",
      language: "en",
      bufferTokenPath: bufferTokenFile,
      bufferApiEndpoint: mockBufferUrl,
    });

    assert.equal(brandPostRes.ok, true);
    assert.equal(brandPostRes.targetKey, "x-brand-content");
    assert.equal(brandPostRes.tweetId, "buf_brand_888");
    assert.equal(lastChannelId, BUFFER_CHANNELS.brand);
    assert.ok(brandPostRes.tweetText.includes("🚨 [Indie Radar]"));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("Mutual exclusion: personal and brand X accounts are strictly mutually exclusive", async () => {
  // Scenario 1: deliveries already has a 'sent' record for subject_id = 123 on x-personal-content
  // Attempting to send for x-brand-content must be skipped.
  const personalSentDb: any = (strings: TemplateStringsArray, ...values: any[]) => {
    const q = strings.join("?");
    if (
      q.includes("SELECT 1 FROM deliveries") &&
      q.includes("target_key IN ('x-personal-content', 'x-brand-content')") &&
      q.includes("status = 'sent'")
    ) {
      const subjectId = values[0];
      if (subjectId === "123") {
        return Promise.resolve([{ exists: 1 }]);
      }
    }
    return Promise.resolve([]);
  };

  // Direct helper verification
  assert.equal(await isXArticleAlreadySent("123", personalSentDb), true);
  assert.equal(await isXArticleAlreadySent("456", personalSentDb), false);

  // 1a. Via sendXPost: English product targeting x-brand-content
  const brandAttemptRes = await sendXPost({
    articleId: "123",
    title: "Awesome Dev Tool",
    summary: "High performance dev tool",
    sourceName: "Product Hunt",
    language: "en",
    db: personalSentDb,
  });
  assert.equal(brandAttemptRes.ok, false);
  assert.equal(brandAttemptRes.skipped, true);
  assert.equal(brandAttemptRes.targetKey, "x-brand-content");
  assert.equal(brandAttemptRes.reason, "already_sent_x_mutual_exclusion");

  // 1b. Via mirrorToX: English product targeting x-brand-content
  const brandMirrorRes = await mirrorToX(
    {
      title: "Awesome Dev Tool",
      summary: "High performance dev tool",
      source_name: "Product Hunt",
      language: "en",
    },
    "123",
    "selected:article:123",
    personalSentDb
  );
  assert.deepEqual(brandMirrorRes, {
    ok: false,
    skipped: true,
    reason: "already_sent_x_mutual_exclusion",
  });

  // Scenario 2: deliveries already has a 'sent' record for subject_id = 123 on x-brand-content
  // Attempting to send for x-personal-content must be skipped.
  const brandSentDb: any = (strings: TemplateStringsArray, ...values: any[]) => {
    const q = strings.join("?");
    if (
      q.includes("SELECT 1 FROM deliveries") &&
      q.includes("target_key IN ('x-personal-content', 'x-brand-content')") &&
      q.includes("status = 'sent'")
    ) {
      const subjectId = values[0];
      if (subjectId === "123") {
        return Promise.resolve([{ exists: 1 }]);
      }
    }
    return Promise.resolve([]);
  };

  // Direct helper verification
  assert.equal(await isXArticleAlreadySent("123", brandSentDb), true);
  assert.equal(await isXArticleAlreadySent("789", brandSentDb), false);

  // 2a. Via sendXPost: Chinese product with author handle targeting x-personal-content
  const personalAttemptRes = await sendXPost({
    articleId: "123",
    title: "出海利器",
    summary: "独立开发者的出海情报工具",
    sourceName: "V2EX",
    author: "@louis__cai",
    db: brandSentDb,
  });
  assert.equal(personalAttemptRes.ok, false);
  assert.equal(personalAttemptRes.skipped, true);
  assert.equal(personalAttemptRes.targetKey, "x-personal-content");
  assert.equal(personalAttemptRes.reason, "already_sent_x_mutual_exclusion");

  // 2b. Via mirrorToX: Chinese product with author handle targeting x-personal-content
  const personalMirrorRes = await mirrorToX(
    {
      title: "出海利器",
      summary: "独立开发者的出海情报工具",
      source_name: "V2EX",
      author: "@louis__cai",
    },
    "123",
    "selected:article:123",
    brandSentDb
  );
  assert.deepEqual(personalMirrorRes, {
    ok: false,
    skipped: true,
    reason: "already_sent_x_mutual_exclusion",
  });
});

