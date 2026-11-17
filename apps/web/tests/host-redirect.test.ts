// One hostname serves the site. A request that arrives under a hostname the site used to answer to
// is answered with a permanent redirect to the same path and query on the canonical host. The /tg hop
// is covered too: the redirect keeps the placement label, so the same address on the canonical host
// still writes the click row and then hands the reader to the channel.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { hostRedirectLocation } from "../app/lib/host-redirect.server.ts";
import { startWebServer, type WebServer } from "./web-server.ts";

const CANONICAL = "https://indieradar.cc";

let web: WebServer;
let log: string;
const api = createServer((req, res) => {
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end("{}");
});

before(async () => {
  log = path.join(await mkdtemp(path.join(tmpdir(), "host-redirect-")), "clicks.csv");
  web = await startWebServer(api, { SITE_URL: CANONICAL, TG_CLICKS_LOG: log });
});

after(async () => {
  await web.stop();
});

interface Answer {
  status: number;
  headers: import("node:http").IncomingHttpHeaders;
  body: string;
}

function send(pathname: string, host: string, method: "GET" | "HEAD" = "GET"): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", port: web.port, path: pathname, method, setHost: false,
      headers: { Host: host, "User-Agent": "host-redirect-test" },
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end();
  });
}

test("a previous hostname moves to the canonical host with the path and query intact", async () => {
  for (const host of ["radar.everythingisok.top", "www.radar.everythingisok.top", "www.indieradar.cc", "Radar.EverythingIsOk.Top:443"]) {
    const res = await send("/all?page=2&utm_source=telegram&tag=Agent", host);
    assert.equal(res.status, 301, host);
    assert.equal(res.headers.location, `${CANONICAL}/all?page=2&utm_source=telegram&tag=Agent`, host);
    assert.equal(res.body, "", "a permanent redirect carries no page");
    assert.match(String(res.headers["cache-control"]), /max-age=\d+/, "a rollback must not wait for a browser cache to expire");
  }
});

test("the canonical host is served as it is, and an unrelated host is not rewritten", async () => {
  for (const host of ["indieradar.cc", "indieradar.cc:443", "localhost:3000", ""]) {
    const res = await send("/about", host);
    assert.notEqual(res.status, 301, host);
    assert.equal(res.headers.location, undefined, host);
  }
});

test("the /tg hop keeps the placement label: the row is written on the canonical host", async () => {
  const old = await send("/tg?src=old_host_block", "radar.everythingisok.top");
  assert.equal(old.status, 301);
  assert.equal(old.headers.location, `${CANONICAL}/tg?src=old_host_block`);
  assert.equal(existsSync(log), false, "the hop itself is not a click and writes no row");

  const arrived = await send("/tg?src=old_host_block", "indieradar.cc");
  assert.equal(arrived.status, 302);
  assert.equal(arrived.headers.location, "https://t.me/IndieRadarPro");
  const rows = (await readFile(log, "utf8")).trimEnd().split("\n").slice(1).map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replace(/""/g, '"')));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]![1], "old_host_block", "the redirect preserved the placement the old address named");
});

test("pages rendered on the canonical host name it in canonical and OG, never the previous host", async () => {
  const res = await send("/about", "indieradar.cc");
  assert.equal(res.status, 200, web.logs());
  assert.ok(res.body.includes(`<link rel="canonical" href="${CANONICAL}/about"/>`), "canonical names the canonical host");
  assert.ok(res.body.includes(`<meta property="og:url" content="${CANONICAL}/about"/>`), "og:url names the canonical host");
  assert.ok(!res.body.includes("radar.everythingisok.top"), "the previous host appears in no page address");
});

test("the rule is a function of SITE_URL: only configured hosts move", () => {
  const canonical = "https://indieradar.cc";
  assert.equal(hostRedirectLocation("/items/abc?from=rss", "radar.everythingisok.top", canonical), `${canonical}/items/abc?from=rss`);
  assert.equal(hostRedirectLocation("/?q=a%20b", "www.indieradar.cc", canonical), `${canonical}/?q=a%20b`);
  assert.equal(hostRedirectLocation("/", "indieradar.cc", canonical), null, "the canonical host is not redirected");
  assert.equal(hostRedirectLocation("/", "example.org", canonical), null, "an unrelated host is not ours to move");
  assert.equal(hostRedirectLocation("/", undefined, canonical), null, "a request without Host names no address to move");
  assert.equal(hostRedirectLocation("/", "radar.everythingisok.top", "not an origin"), null, "an unreadable SITE_URL redirects nobody");
  assert.equal(hostRedirectLocation("/x", "radar.everythingisok.top", "http://127.0.0.1:3000"), "http://127.0.0.1:3000/x", "a ported canonical origin keeps its port");
});
