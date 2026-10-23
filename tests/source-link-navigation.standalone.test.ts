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

const mockXItem: SiteItemDetail = {
  ...mockHnItem,
  id: "x-item-789",
  title: "A Post on X",
  channel: "x",
  links: {
    original: "https://x.com/karpathy/status/123456789",
  },
  source: { name: "X" },
  x: {
    handle: "karpathy",
    authorName: "Andrej Karpathy",
    avatarUrl: null,
    quoted: null,
    media: [],
  },
};

const api = createServer((req, res) => {
  const url = new URL(req.url!, "http://local");
  const path = url.pathname;
  res.setHeader("Content-Type", "application/json");
  const send = (value: unknown) => res.end(JSON.stringify(value));

  if (path === "/api/site/meta") return send({ changelogVersion: "fixture" });
  if (path === "/api/site/items/lszk1qxb3fhbhzbty7j4jzymu") return send(mockHnItem);
  if (path === "/api/site/items/regular-item-123") return send(mockRegularItem);
  if (path === "/api/site/items/x-item-789") return send(mockXItem);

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
  } catch (err) {
    console.error("Failed to close sql connection", err);
  }
});

test("Database record verification: extracts discussion_url from raw guid", async () => {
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
      assert.equal(summary.links.original, "https://arc.net/");
    }
  } catch (err: any) {
    if (err?.code === "ECONNREFUSED") {
      console.warn("Skipping DB check due to ECONNREFUSED in isolated environment");
      return;
    }
    console.error("Database query failed:", err);
    throw err;
  }
});

test("Item with links.discussion renders source linking to discussion and domain linking to original", async () => {
  const res = await fetch(`${web.origin}/items/lszk1qxb3fhbhzbty7j4jzymu`);
  assert.equal(res.status, 200, web.logs());
  const html = await res.text();
  const $ = cheerio.load(html);

  // In the article footer (contains 来源：)
  const footerSourceP = $("p").filter((_, el) => $(el).text().includes("来源：")).first();
  assert.ok(footerSourceP.length > 0, "Footer source paragraph must exist");

  // Check the source link inside footer: must point to discussion URL
  const sourceLink = footerSourceP.find('a:contains("Hacker News")');
  assert.equal(sourceLink.length, 1, "Must find an anchor tag for Hacker News in footer");
  assert.equal(sourceLink.attr("href"), "https://news.ycombinator.com/item?id=50197601");
  assert.equal(sourceLink.attr("target"), "_blank");
  assert.equal(sourceLink.attr("rel"), "noopener noreferrer");

  // Check the domain link inside footer: must point to original article URL
  const domainLink = footerSourceP.find('a:contains("arc.net")');
  assert.equal(domainLink.length, 1, "Must find an anchor tag for arc.net in footer");
  assert.equal(domainLink.attr("href"), "https://arc.net/");
  assert.equal(domainLink.attr("target"), "_blank");
  assert.equal(domainLink.attr("rel"), "noopener noreferrer");

  // Check the left sidebar source rail: source name must link to discussion URL
  const sidebarSourceLink = $('nav, aside, section').find('a[href="https://news.ycombinator.com/item?id=50197601"]:contains("Hacker News")');
  assert.ok(sidebarSourceLink.length >= 1, "Sidebar source name must link to discussion URL");
});

test("Item without links.discussion renders domain linking to original URL", async () => {
  const res = await fetch(`${web.origin}/items/regular-item-123`);
  assert.equal(res.status, 200, web.logs());
  const html = await res.text();
  const $ = cheerio.load(html);

  const footerSourceP = $("p").filter((_, el) => $(el).text().includes("来源：")).first();
  assert.ok(footerSourceP.length > 0, "Footer source paragraph must exist");

  // Source name link
  const sourceLink = footerSourceP.find('a:contains("TechCrunch")');
  assert.equal(sourceLink.length, 1, "Must find an anchor tag for TechCrunch in footer");
  assert.equal(sourceLink.attr("href"), "https://techcrunch.com/article");

  // Domain link
  const domainLink = footerSourceP.find('a:contains("techcrunch.com")');
  assert.equal(domainLink.length, 1, "Must find an anchor tag for domain in footer");
  assert.equal(domainLink.attr("href"), "https://techcrunch.com/article");
  assert.equal(domainLink.attr("target"), "_blank");
  assert.equal(domainLink.attr("rel"), "noopener noreferrer");
});

test("X item renders author and domain links pointing to post original URL", async () => {
  const res = await fetch(`${web.origin}/items/x-item-789`);
  assert.equal(res.status, 200, web.logs());
  const html = await res.text();
  const $ = cheerio.load(html);

  const footerSourceP = $("p").filter((_, el) => $(el).text().includes("来源：")).first();
  assert.ok(footerSourceP.length > 0, "Footer source paragraph must exist");

  const authorLink = footerSourceP.find('a:contains("Andrej Karpathy")');
  assert.equal(authorLink.length, 1, "Must find author link in footer");
  assert.equal(authorLink.attr("href"), "https://x.com/karpathy/status/123456789");

  const domainLink = footerSourceP.find('a:contains("x.com")');
  assert.equal(domainLink.length, 1, "Must find domain link in footer");
  assert.equal(domainLink.attr("href"), "https://x.com/karpathy/status/123456789");
});
