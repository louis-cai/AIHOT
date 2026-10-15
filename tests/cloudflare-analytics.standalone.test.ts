import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const ROOT_TSX_PATH = resolve(import.meta.dirname, "../apps/web/app/root.tsx");
const BUILD_SERVER_PATH = resolve(import.meta.dirname, "../apps/web/build/server/index.js");
const BEACON_URL = "https://static.cloudflareinsights.com/beacon.min.js";
const BEACON_TOKEN = "d36ed6e69b5547efb12f0cbcbe23851e";

test("Cloudflare Web Analytics beacon is configured in apps/web/app/root.tsx Layout head", () => {
  const content = readFileSync(ROOT_TSX_PATH, "utf8");

  // Verify beacon script presence in source
  assert.ok(
    content.includes(BEACON_URL),
    `Expected root.tsx to reference Cloudflare beacon URL: ${BEACON_URL}`
  );
  assert.ok(
    content.includes(BEACON_TOKEN),
    `Expected root.tsx to contain beacon token: ${BEACON_TOKEN}`
  );

  // Verify it is placed inside Layout component's <head>
  const layoutStart = content.indexOf("export function Layout");
  assert.ok(layoutStart !== -1, "Layout component must exist in root.tsx");
  const layoutSlice = content.slice(layoutStart);
  const headEnd = layoutSlice.indexOf("</head>");
  assert.ok(headEnd !== -1, "<head> tag must exist in Layout");
  const headContent = layoutSlice.slice(0, headEnd);

  assert.ok(
    headContent.includes(BEACON_URL),
    "Beacon script must be located inside <head> of Layout"
  );
  assert.ok(
    headContent.includes(`data-cf-beacon='{"token": "${BEACON_TOKEN}"}'`) ||
    headContent.includes(`data-cf-beacon="{\\"token\\": \\"${BEACON_TOKEN}\\"}"`),
    "data-cf-beacon attribute must contain the exact JSON token"
  );
});

test("Cloudflare Web Analytics beacon is bundled in server build output", () => {
  assert.ok(existsSync(BUILD_SERVER_PATH), `Build output not found at ${BUILD_SERVER_PATH}. Run build first.`);
  const buildContent = readFileSync(BUILD_SERVER_PATH, "utf8");

  assert.ok(
    buildContent.includes(BEACON_URL),
    "Server bundle must contain Cloudflare beacon script URL"
  );
  assert.ok(
    buildContent.includes(BEACON_TOKEN),
    "Server bundle must contain the Cloudflare beacon token"
  );
});

test("Live smoke test: Cloudflare Analytics beacon CDN endpoint returns 200", async () => {
  const res = await fetch(BEACON_URL);
  assert.equal(res.status, 200, `Expected HTTP 200 from ${BEACON_URL}, got ${res.status}`);
  const scriptText = await res.text();
  assert.ok(scriptText.length > 500, `Expected non-empty script body from ${BEACON_URL}`);
  assert.ok(
    scriptText.includes("cloudflare") || scriptText.includes("beacon"),
    "Expected Cloudflare beacon script content"
  );
});
