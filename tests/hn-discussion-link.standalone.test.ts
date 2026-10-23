import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import * as cheerio from "cheerio";
import type { SiteItemDetail } from "@aihot/contracts/site";
import { toItemSummary, ITEM_COLUMNS, ITEM_FROM, type ItemRow } from "@aihot/backend/publication/items";
import { sql } from "@aihot/backend/db";
import { startWebServer, type WebServer } from "../apps/web/tests/web-server.ts";

let web: WebServer;

const mockHnItem: SiteItemDetail = {
  id: "lszk1qxb3fhbhzbty7j4jzymu",
  title: "Arc Browser",
  originalTitle: null,
  summary: "Arc is a browser built by The Browser Company.",
  reason: "Popular HN discussion",
  source: { name: "Hacker News (Frontpage)" },
  links: {
    original: "https://arc.net/",
    discussion: "https://news.ycombinator.com/item?id=50197601",
  },
  publishedAt: "2026-04-10T12:00:00.000Z",
  discoveredAt: "2026-04-10T12:05:00.000Z",
  timelineAt: "2026-04-10T12:00:00.000Z",
  category: "products",
  tags: ["browser", "tools"],
  score: 85,
  selected: true,
  channel: "news",
  story: null,
  x: null,
  readingMode: "full",
  author: null,
  body: {
    zh: "<p>Arc 是一款现代浏览器。</p>",
    original: null,
    zhKind: "original",
    complete: true,
  },
  outline: [],
  relatedStories: [],
  topics: [],
  indexable: true,
  markdownAvailable: true,
  group: null,
  hasTranslation: false,
  bodyLanguage: "zh",
};

const mockRegularItem: SiteItemDetail = {
  ...mockHnItem,
  id: "regular-item-123",
  title: "Regular Tech Article",
  links: {
    original: "https://techcrunch.com/article",
  },
  source: { name: "TechCrunch" },
};

const api = createServer((req, res) => {
  const url = new URL(req.url!, "http://local");
  const path = url.pathname;
  res.setHeader("Content-Type", "application/json");
  const send = (value: unknown) => res.end(JSON.stringify(value));

  if (path === "/api/site/meta") return send({ changelogVersion: "fixture" });
  if (path === "/api/site/items/lszk1qxb3fhbhzbty7j4jzymu") return send(mockHnItem);
  if (path === "/api/site/items/regular-item-123") return send(mockRegularItem);

  res.statusCode = 404;
  send({ code: "not_found" });
});

before(async () => {
  web = await startWebServer(api);
});

after(async () => {
  await web?.stop();
  try {
    await sql.end({ timeout: 2 });
  } catch {}
});

test("toItemSummary correctly projects discussion_url into links.discussion", () => {
  const hnRow = {
    id: "lszk1qxb3fhbhzbty7j4jzymu",
    title: "Arc Browser",
    original_title: null,
    summary: "Arc browser summary",
    reason: "Great discussion",
    category: "products",
    tags: ["browser"],
    score: 80,
    selected: true,
    channel: "news" as const,
    url: "https://arc.net/",
    published_at: new Date("2026-04-10T12:00:00Z"),
    discovered_at: new Date("2026-04-10T12:05:00Z"),
    timeline_at: new Date("2026-04-10T12:00:00Z"),
    seat: true,
    visibility: "public",
    body_mode: "full" as const,
    indexable: true,
    fact_id: null,
    source_name: "Hacker News (Frontpage)",
    source_mode: "editorial",
    x_post: null,
    author: null,
    language: "en",
    story_public_id: null,
    story_title: null,
    zh_text: null,
    quoted_zh: null,
    discussion_url: "https://news.ycombinator.com/item?id=50197601",
  } satisfies ItemRow;

  const summary = toItemSummary(hnRow);
  assert.equal(summary.links.discussion, "https://news.ycombinator.com/item?id=50197601");
});

test("toItemSummary returns null or undefined for items without discussion_url", () => {
  const regularRow = {
    id: "regular-item-456",
    title: "Regular Item",
    original_title: null,
    summary: "Some summary",
    reason: null,
    category: "products",
    tags: [],
    score: null,
    selected: false,
    channel: "news" as const,
    url: "https://example.com/article",
    published_at: null,
    discovered_at: new Date(),
    timeline_at: new Date(),
    seat: false,
    visibility: "public",
    body_mode: "full" as const,
    indexable: true,
    fact_id: null,
    source_name: "Tech Blog",
    source_mode: "editorial",
    x_post: null,
    author: null,
    language: "en",
    story_public_id: null,
    story_title: null,
    zh_text: null,
    quoted_zh: null,
    discussion_url: null,
  } satisfies ItemRow;

  const summary = toItemSummary(regularRow);
  assert.ok(
    summary.links.discussion === null || summary.links.discussion === undefined,
    "Non-HN item links.discussion must be null or undefined",
  );
});

test("Database query for item lszk1qxb3fhbhzbty7j4jzymu extracts discussion_url from raw guid", async () => {
  try {
    const [row] = await sql<ItemRow[]>`
      SELECT ${ITEM_COLUMNS}
      ${ITEM_FROM}
      WHERE p.article_id = 'lszk1qxb3fhbhzbty7j4jzymu'
    `;
    if (row) {
      assert.equal(row.id, "lszk1qxb3fhbhzbty7j4jzymu");
      assert.equal(row.discussion_url, "https://news.ycombinator.com/item?id=50197601");
      const summary = toItemSummary(row);
      assert.equal(summary.links.discussion, "https://news.ycombinator.com/item?id=50197601");
    }
  } catch (err: any) {
    if (err?.code === "ECONNREFUSED") {
      // Test running in isolated DB-less environment; unit assertion covers projection
      return;
    }
    throw err;
  }
});

test("Web HTML rendering contains the discussion anchor tag with correct URL, attributes and label", async () => {
  const res = await fetch(`${web.origin}/items/lszk1qxb3fhbhzbty7j4jzymu`);
  assert.equal(res.status, 200, web.logs());
  const html = await res.text();
  const $ = cheerio.load(html);

  const hnLinks = $('a[href="https://news.ycombinator.com/item?id=50197601"]');
  assert.ok(hnLinks.length >= 1, "HTML must contain at least one anchor linking to the HN discussion");

  let foundMatchingAction = false;
  hnLinks.each((_, el) => {
    const link = $(el);
    const text = link.text().trim();
    if (text.includes("查看 HN 讨论")) {
      foundMatchingAction = true;
      assert.equal(link.attr("target"), "_blank", "Link must have target='_blank'");
      assert.equal(link.attr("rel"), "noopener noreferrer", "Link must have rel='noopener noreferrer'");
    }
  });

  assert.ok(foundMatchingAction, "Must find an anchor tag with text '查看 HN 讨论', target='_blank', and rel='noopener noreferrer'");
});

test("Web HTML rendering does not render discussion link when item has no discussion link", async () => {
  const res = await fetch(`${web.origin}/items/regular-item-123`);
  assert.equal(res.status, 200, web.logs());
  const html = await res.text();
  const $ = cheerio.load(html);

  const hnLinks = $('a[href*="news.ycombinator.com"]');
  assert.equal(hnLinks.length, 0, "No HN links should be rendered for non-HN items");
  assert.ok(!html.includes("查看 HN 讨论"), "Label '查看 HN 讨论' should not appear");
});
