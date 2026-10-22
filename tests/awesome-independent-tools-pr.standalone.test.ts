import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const TODO_PATH = resolve(import.meta.dirname, "../TODO.md");
const LEDGER_PATH = resolve(import.meta.dirname, "../TG_SUBMISSION_LEDGER.md");

const PR_URL = "https://github.com/yaolifeng0629/Awesome-independent-tools/pull/176";
const TARGET_SITE_URL = "https://radar.everythingisok.top";
const EXPECTED_PR_TITLE = "feat: add Indie Radar to curated information channels";
const EXPECTED_ENTRY_ZH = "- [Indie Radar](https://radar.everythingisok.top) - 专为出海开发者与独立黑客打造的 90% 降噪情报雷达，每日精选海外新工具、开源基建与变现实录";
const EXPECTED_ENTRY_EN = "- [Indie Radar](https://radar.everythingisok.top) - Curated daily signals, high-growth tools, and open-source infrastructure for indie hackers and global builders.";

test("TODO.md records PR #176 submission to yaolifeng0629/Awesome-independent-tools", () => {
  assert.ok(existsSync(TODO_PATH), `TODO.md must exist at ${TODO_PATH}`);
  const content = readFileSync(TODO_PATH, "utf8");

  assert.ok(
    content.includes("Awesome-independent-tools 收录 PR"),
    "TODO.md must contain entry for Awesome-independent-tools PR"
  );
  assert.ok(
    content.includes(PR_URL),
    `TODO.md must include the exact PR URL: ${PR_URL}`
  );
});

test("TG_SUBMISSION_LEDGER.md tracks yaolifeng0629/Awesome-independent-tools PR#176 under review", () => {
  assert.ok(existsSync(LEDGER_PATH), `TG_SUBMISSION_LEDGER.md must exist at ${LEDGER_PATH}`);
  const content = readFileSync(LEDGER_PATH, "utf8");

  assert.ok(
    content.includes("yaolifeng0629/Awesome-independent-tools PR#176"),
    "TG_SUBMISSION_LEDGER.md must track yaolifeng0629/Awesome-independent-tools PR#176"
  );
  assert.match(
    content,
    /yaolifeng0629\/Awesome-independent-tools PR#176（在审）/,
    "TG_SUBMISSION_LEDGER.md entry must record status as （在审）"
  );
});

test("Live GitHub verification: PR #176 is OPEN with correct branch, files, and author", () => {
  const stdout = execSync(
    `gh pr view ${PR_URL} --json number,title,state,url,headRefName,baseRefName,author,files`,
    { encoding: "utf8" }
  );

  const pr = JSON.parse(stdout);
  assert.equal(pr.number, 176, "PR number must be 176");
  assert.equal(pr.state, "OPEN", "PR state must be OPEN");
  assert.equal(pr.title, EXPECTED_PR_TITLE, `PR title must match "${EXPECTED_PR_TITLE}"`);
  assert.equal(pr.baseRefName, "main", "Target branch must be main");
  assert.equal(pr.headRefName, "feat/add-indie-radar", "Head branch must be feat/add-indie-radar");
  assert.equal(pr.author?.login, "louis-cai", "Author must be louis-cai");

  const files = (pr.files || []).map((f: { path: string }) => f.path);
  assert.ok(files.includes("README.md"), "PR must modify README.md");
  assert.ok(files.includes("README_en.md"), "PR must modify README_en.md");
});

test("Live smoke test: Indie Radar production URL returns HTTP 200 and matches branding", async () => {
  const res = await fetch(TARGET_SITE_URL, {
    headers: { "User-Agent": "IndieRadar-SmokeTest/1.0" },
  });
  assert.equal(res.status, 200, `Expected HTTP 200 from ${TARGET_SITE_URL}, got ${res.status}`);
  const text = await res.text();
  assert.ok(
    text.includes("Indie Radar") || text.includes("出海"),
    `Expected response from ${TARGET_SITE_URL} to contain site branding`
  );
});

test("PR fork content verification: exact entry strings are present in README.md and README_en.md", () => {
  const diffStdout = execSync(
    `gh pr diff ${PR_URL}`,
    { encoding: "utf8" }
  );

  assert.ok(
    diffStdout.includes(EXPECTED_ENTRY_ZH),
    `PR diff must contain exact Chinese entry: ${EXPECTED_ENTRY_ZH}`
  );
  assert.ok(
    diffStdout.includes(EXPECTED_ENTRY_EN),
    `PR diff must contain exact English entry: ${EXPECTED_ENTRY_EN}`
  );
});
