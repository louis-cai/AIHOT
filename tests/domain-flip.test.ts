// After the move to indieradar.cc, every address the site publishes names the canonical host and only
// it: the sitemap's <loc>, the feeds' links, and robots.txt's Sitemap line. SITE_URL is set before the
// app reads its configuration, so the check runs through the real routes rather than a copy of them.
import "./setup.ts";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";

const CANONICAL = "https://indieradar.cc";
const PREVIOUS = "radar.everythingisok.top";
process.env.SITE_URL = CANONICAL;

const { buildApp } = await import("../apps/api/src/app.ts");
const { config } = await import("@aihot/backend/config");
const { closeDb } = await import("@aihot/backend/db");
const { stopBoss } = await import("@aihot/backend/jobs/queue");

const app = await buildApp();
after(async () => {
  await app.close();
  await stopBoss();
  await closeDb();
});

test("the app reads SITE_URL as the canonical origin", () => {
  // The two below compare published addresses against the host the app was configured with; this
  // pins that host first, so a wrong address fails here rather than inside a document assertion.
  assert.equal(config.siteUrl, CANONICAL);
});

const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
const urls = (text: string) => text.match(/https?:\/\/[^\s"'<>]+/g) ?? [];

test("the sitemap lists the canonical host for every address and never the previous one", async () => {
  const res = await app.inject("/sitemap.xml");
  assert.equal(res.statusCode, 200);
  const listed = locs(res.body);
  assert.ok(listed.length > 0, "the sitemap lists addresses");
  for (const loc of listed) assert.ok(loc.startsWith(`${CANONICAL}/`) || loc === CANONICAL, loc);
  assert.equal(res.body.includes(PREVIOUS), false, "the previous host is gone from the sitemap");
  // One host only: no address in the document is written twice under different hosts.
  assert.equal(new Set(listed.map((loc) => new URL(loc).host)).size, 1);
});

test("the feeds link the canonical host, and robots.txt sends crawlers there once", async () => {
  for (const path of ["/feed.xml", "/feed/all.xml", "/feed/daily.xml"]) {
    const res = await app.inject(path);
    assert.equal(res.statusCode, 200, path);
    assert.ok(res.body.includes(`<link>${CANONICAL}`), `${path} links the canonical host`);
    assert.equal(res.body.includes(PREVIOUS), false, `${path} names no previous host`);
  }

  const robots = await app.inject("/robots.txt");
  assert.equal(robots.statusCode, 200);
  assert.match(robots.body, new RegExp(`^Sitemap: ${CANONICAL}/sitemap\\.xml$`, "m"));
  assert.equal(robots.body.includes(PREVIOUS), false, "robots.txt names no previous host");
  assert.deepEqual(urls(robots.body), [`${CANONICAL}/sitemap.xml`], "the file carries exactly one address");
});

/**
 * The addresses above come from SITE_URL. A literal one would keep working through today's 301 and
 * then break silently on a channel with no redirect (a Telegram message, a tweet, a Reddit footer),
 * so shipped source must name only the canonical host. Tests may name the previous one.
 */
const SOURCE_DIRS = ["packages", "apps", "modules", "site", "scripts", "growth_tools"];
const SOURCE_EXT = new Set([".ts", ".tsx", ".py"]);
const SKIP_DIRS = new Set(["node_modules", "build", "dist", ".data", "tests"]);
/** The one shipped file allowed to name a previous host: the rule that moves it to the canonical one. */
const REDIRECT_RULE = "apps/web/app/lib/host-redirect.server.ts";

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...sourceFiles(path.join(dir, entry.name)));
      continue;
    }
    if (!SOURCE_EXT.has(path.extname(entry.name)) || entry.name.includes(".test.")) continue;
    out.push(path.join(dir, entry.name));
  }
  return out;
}

const ROOT = path.resolve(import.meta.dirname, "..");
const scanned = SOURCE_DIRS.flatMap((dir) => sourceFiles(path.join(ROOT, dir)));

test("shipped source names no previous host; only the redirect rule may", () => {
  assert.ok(scanned.length > 100, `the scan reaches the source tree (${scanned.length} files)`);
  assert.ok(scanned.includes(path.join(ROOT, REDIRECT_RULE)), "the redirect rule is inside the scan");

  const hits = scanned.flatMap((file) =>
    file.endsWith(REDIRECT_RULE)
      ? []
      : readFileSync(file, "utf8").split("\n").flatMap((line, i) =>
          line.includes(PREVIOUS) ? [`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`] : [],
        ),
  );
  assert.deepEqual(hits, [], "a hardcoded previous host survives in user-facing source");
});

test("the redirect rule still names the host it moves", () => {
  const rule = readFileSync(path.join(ROOT, REDIRECT_RULE), "utf8");
  assert.ok(rule.includes(PREVIOUS), "the rule names the previous host it redirects");
});
