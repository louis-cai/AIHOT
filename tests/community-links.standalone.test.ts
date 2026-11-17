import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import * as cheerio from "cheerio";
import { SITE } from "@aihot/site";
import { startWebServer, type WebServer } from "../apps/web/tests/web-server.ts";

let web: WebServer;
const api = createServer((req, res) => {
  const url = new URL(req.url!, "http://local");
  const path = url.pathname;
  res.setHeader("Content-Type", "application/json");
  const send = (value: unknown) => res.end(JSON.stringify(value));
  if (path === "/api/site/meta") return send({ changelogVersion: "fixture" });
  if (path === "/api/site/contact") return send({ makerAvatar: null, wechatQr: null, feishuQr: null });
  if (path === "/api/site/stats") {
    return send({
      sources: 120,
      items: 4500,
      selected: 320,
      dailies: 45,
      day: { collected: 150, selected: 12 },
      sourceKinds: { x_search: 20, rss: 80, web_list: 20 },
      latest: [],
      sampleSources: [],
    });
  }
  if (path === "/api/site/timeline") {
    return send({ filters: { channel: "all", category: null, tag: null }, cards: [], nextCursor: null, hot: null, dayCounts: {} });
  }
  res.statusCode = 404;
  send({ code: "not_found" });
});

before(async () => {
  web = await startWebServer(api);
});

after(async () => {
  await web?.stop();
});

test("SITE configuration contains verified community links", () => {
  assert.ok(SITE.community, "SITE.community must be configured");
  assert.equal(SITE.community.telegram, "https://t.me/IndieRadarPro");
  assert.equal(SITE.community.telegramGroup, "https://t.me/IndieRadarPro");
  assert.equal(SITE.community.discord, "https://discord.gg/hHjUj5R7");
  assert.equal(SITE.community.reddit, "https://www.reddit.com/r/IndieRadar");
  assert.equal(SITE.community.githubRepo, "https://github.com/louis-cai/daily-indie-radar");
});

test("Desktop Sidebar footer renders community hub links with target and rel attributes", async () => {
  const res = await fetch(`${web.origin}/`);
  assert.equal(res.status, 200, web.logs());
  const html = await res.text();
  const $ = cheerio.load(html);

  const sidebar = $("aside");
  assert.ok(sidebar.length > 0, "Sidebar aside element must exist");
  assert.match(sidebar.text(), /关注我们/);

  const links = [
    { name: "Telegram", href: "/tg?src=footer_icon" },
    { name: "Discord", href: SITE.community.discord },
    { name: "Reddit", href: SITE.community.reddit },
    { name: "GitHub", href: SITE.community.githubRepo },
  ];

  for (const { name, href } of links) {
    const el = sidebar.find(`a[href="${href}"]`);
    assert.ok(el.length > 0, `Sidebar must render link for ${name}: ${href}`);
    assert.equal(el.attr("target"), "_blank", `${name} must have target="_blank"`);
    // The Telegram ask goes through /tg, which keeps its referer to log the click's origin.
    assert.equal(el.attr("rel"), name === "Telegram" ? "noopener" : "noopener noreferrer", `${name} must not leak the opener`);
    assert.ok(el.find("svg").length > 0, `${name} must have an SVG icon`);
  }
});

test("Mobile /more route renders '关注与社区' group with Telegram, Discord, and Reddit links and subtitles", async () => {
  const res = await fetch(`${web.origin}/more`);
  assert.equal(res.status, 200, web.logs());
  const html = await res.text();
  const $ = cheerio.load(html);

  assert.match(html, /关注与社区/);

  const links = [
    { name: "Telegram", href: "/tg?src=more_link", expectedTitle: "Telegram 频道", expectedSub: "@IndieRadarPro" },
    { name: "Discord", href: SITE.community.discord, expectedTitle: "Discord 社区", expectedSub: "出海与独立开发者" },
    { name: "Reddit", href: SITE.community.reddit, expectedTitle: "Reddit 社区", expectedSub: "r/IndieRadar" },
  ];

  for (const { name, href, expectedTitle, expectedSub } of links) {
    const el = $(`a[href="${href}"]`);
    assert.ok(el.length > 0, `More page must render link for ${name}: ${href}`);
    assert.equal(el.attr("target"), "_blank");
    assert.ok((el.attr("rel") ?? "").includes("noopener"), `${name} must not leak the opener`);
    assert.match(el.text(), new RegExp(expectedTitle), `${name} title mismatch`);
    assert.match(el.text(), new RegExp(expectedSub), `${name} subtitle mismatch`);
    assert.ok(el.find("svg").length > 0, `${name} must contain an SVG icon`);
  }
});

test("About page (/about) renders '官方社区与订阅矩阵' card group with external links", async () => {
  const res = await fetch(`${web.origin}/about`);
  assert.equal(res.status, 200, web.logs());
  const html = await res.text();
  const $ = cheerio.load(html);

  assert.match(html, /官方社区与订阅矩阵/);
  assert.match(html, /社区与订阅/);

  const links = [
    { name: "Telegram", href: "/tg?src=about_link", label: "Telegram 频道", handle: "@IndieRadarPro" },
    { name: "Discord", href: SITE.community.discord, label: "Discord 社区", handle: "Indie Radar Server" },
    { name: "Reddit", href: SITE.community.reddit, label: "Reddit 社区", handle: "r/IndieRadar" },
    { name: "GitHub", href: SITE.community.githubRepo, label: "GitHub 每日归档", handle: "louis-cai/daily-indie-radar" },
  ];

  for (const { name, href, label, handle } of links) {
    const el = $(`a[href="${href}"]`);
    assert.ok(el.length > 0, `About page must render card for ${name}: ${href}`);
    assert.equal(el.attr("target"), "_blank");
    assert.ok((el.attr("rel") ?? "").includes("noopener"), `${name} must not leak the opener`);
    assert.match(el.text(), new RegExp(label), `${name} card title mismatch`);
    assert.match(el.text(), new RegExp(handle), `${name} card handle mismatch`);
    assert.ok(el.find("svg").length > 0, `${name} card must contain an SVG icon`);
  }
});
