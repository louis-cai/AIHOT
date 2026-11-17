// GET /tg is the one measured exit: it appends a row (before answering) and redirects to the channel.
// The tests read the file it actually wrote, so a redirect that skipped the log would fail here.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { startWebServer, type WebServer } from "./web-server.ts";

let web: WebServer;
let log: string;
const upstreamPaths: string[] = [];
const api = createServer((req, res) => {
  upstreamPaths.push(req.url ?? "");
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end("{}");
});

before(async () => {
  log = path.join(await mkdtemp(path.join(tmpdir(), "tg-clicks-")), "clicks.csv");
  web = await startWebServer(api, { TG_CLICKS_LOG: log });
});

after(async () => {
  await web.stop();
});

interface Answer {
  status: number;
  headers: import("node:http").IncomingHttpHeaders;
  body: string;
}

function send(pathname: string, method: "GET" | "HEAD", headers: Record<string, string> = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ hostname: "127.0.0.1", port: web.port, path: pathname, method, headers }, (res) => {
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

/** The log's data rows, split as the CSV they are (every field is quoted). */
async function rows(): Promise<string[][]> {
  const text = await readFile(log, "utf8");
  return text.trimEnd().split("\n").slice(1).map((line) => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1]!.replace(/""/g, '"')));
}

test("a click is logged before the reader is redirected to the channel", async () => {
  const res = await send("/tg?src=home_block", "GET", {
    Referer: "https://radar.everythingisok.top/",
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0 Trailing",
  });
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, "https://t.me/IndieRadarPro");
  assert.equal(res.headers["cache-control"], "private, no-store");
  assert.equal(res.body, "");

  const [row] = await rows();
  assert.ok(row, "the click wrote a row");
  const [at, src, referer, ipHash, userAgent] = row;
  assert.equal(src, "home_block");
  assert.equal(referer, "https://radar.everythingisok.top/");
  assert.match(ipHash!, /^[0-9a-f]{16}$/, "the address is kept as a short digest, never in the clear");
  assert.equal(userAgent!.length, 120, "the user agent is cut to 120 characters");
  assert.match(at!, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, "the timestamp is ISO 8601");
  assert.deepEqual(upstreamPaths, [], "/tg is answered here, not proxied to the api");
});

test("each hit appends exactly one row, and HEAD counts like GET", async () => {
  const before = (await rows()).length;
  const head = await send("/tg?src=item_block", "HEAD");
  assert.equal(head.status, 302);
  assert.equal(head.headers.location, "https://t.me/IndieRadarPro");
  assert.equal(head.body, "");
  const after = await rows();
  assert.equal(after.length, before + 1);
  assert.equal(after.at(-1)![1], "item_block");
});

test("an unusable src is still recorded, under a label that names no placement", async () => {
  await send("/tg?src=%3Cscript%3E", "GET");
  await send("/tg", "GET");
  const rows_ = await rows();
  assert.equal(rows_.at(-2)![1], "script", "letters from an injected value survive as a plain label");
  assert.equal(rows_.at(-1)![1], "unlabelled", "a redirect without src is not lost");
});

test("the address behind the local tunnel is read from CF-Connecting-IP, and never stored raw", async () => {
  await send("/tg?src=footer_icon", "GET", { "CF-Connecting-IP": "203.0.113.9" });
  const [row] = (await rows()).slice(-1);
  const ipHash = row![3]!;
  assert.match(ipHash, /^[0-9a-f]{16}$/);
  assert.notEqual(ipHash, "203.0.113.9");
  const { createHash } = await import("node:crypto");
  assert.equal(ipHash, createHash("sha256").update("203.0.113.9").digest("hex").slice(0, 16));
});
