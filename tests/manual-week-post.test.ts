// The two W1 curated-post cron jobs fire at 10:00 and 13:00 Asia/Shanghai and must pick different
// posts, and every rendered post must carry the owned-site footer. The host clock is UTC, so the
// script reads the schedule's own clock. These tests run the real script in dry-run mode
// (INDIE_DRY_RUN=1) with a state file and a bot-token path outside the repository: a run that
// reached the send path would fail on the missing token instead of posting, so a clean dry run also
// proves no request to api.telegram.org was attempted.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");
const SCRIPT = path.join(ROOT, "scripts/manual_week_post.py");
const LIVE_STATE = path.join(ROOT, "scripts/manual_week_state.json");
const PYTHON = process.env.INDIE_TEST_PYTHON ?? "python3";
const MISSING_TOKEN = path.join(tmpdir(), "w1post-token-that-does-not-exist");
const SITE_URL = "https://indieradar.cc";
const DATES = [
  "2026-12-08",
  "2026-12-09",
  "2026-12-10",
  "2026-12-11",
  "2026-12-12",
  "2026-12-13",
  "2026-12-14",
];
// The cron pair, expressed as Asia/Shanghai wall-clock hours.
const HOURS = [10, 13];

type Run = { status: number | null; stdout: string; stderr: string };

type Chosen = { index: number; date: string; slot: number };

const HEADER = /^\[DRY\] would send post#(\d+)\/14 key=(\d{4}-\d{2}-\d{2})#slot(\d)/m;

// Inherited SITE_URL / INDIE_* must not leak into a cell: every run states its own values. TZ=UTC
// matches the VPS cron host, which is where the slot bug came from.
function env(extra: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || key.startsWith("INDIE_") || key === "SITE_URL") continue;
    clean[key] = value;
  }
  return {
    ...clean,
    TZ: "UTC",
    INDIE_DRY_RUN: "1",
    INDIE_TOKEN_FILE: MISSING_TOKEN,
    ...extra,
  };
}

function run(extra: Record<string, string>, state?: unknown): Run {
  const dir = mkdtempSync(path.join(tmpdir(), "w1post-"));
  const stateFile = path.join(dir, "state.json");
  if (state !== undefined) writeFileSync(stateFile, JSON.stringify(state));
  try {
    const r = spawnSync(PYTHON, [SCRIPT], {
      env: env({ INDIE_STATE: stateFile, ...extra }),
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(r.error, undefined, `could not run ${PYTHON}: ${String(r.error)}`);
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function chosen(result: Run, context: string): Chosen {
  const match = HEADER.exec(result.stdout);
  assert.ok(
    match,
    `${context}: expected a dry-run header, got stdout=${JSON.stringify(result.stdout.slice(0, 200))} stderr=${JSON.stringify(result.stderr.slice(0, 300))}`,
  );
  return { index: Number(match[1]), date: match[2], slot: Number(match[3]) };
}

function footerLine(text: string): string {
  const lines = text.split("\n").filter((line) => line.includes("📖 更多出海情报"));
  assert.equal(lines.length, 1, `expected exactly one owned-site footer line, found ${lines.length}`);
  return lines[0];
}

function urlHosts(text: string): string[] {
  // Telegram HTML mode escapes the "&" separators; decode before parsing the URL.
  const decoded = text.replace(/&amp;/g, "&");
  return [...decoded.matchAll(/https?:\/\/[^\s<>]+/g)].map((m) => new URL(m[0]).host);
}

test("every (date, hour) cell maps to posts 1..14 with no duplicate", () => {
  const cells: { cell: string; chosen: Chosen }[] = [];
  for (const date of DATES) {
    for (const hour of HOURS) {
      const result = run({ INDIE_FAKE_DATE: date, INDIE_FAKE_HOUR: String(hour) });
      assert.equal(result.status, 0, `${date} ${hour}:00 exit ${result.status}: ${result.stderr}`);
      cells.push({ cell: `${date} ${String(hour).padStart(2, "0")}:00 +08:00`, chosen: chosen(result, `${date} ${hour}`) });
    }
  }

  console.log("cell (Asia/Shanghai) -> post index");
  for (const { cell, chosen: c } of cells) {
    console.log(`  ${cell} -> post#${c.index} (key=${c.date}#slot${c.slot})`);
  }

  const indexes = cells.map((c) => c.chosen.index);
  assert.deepEqual(
    [...indexes].sort((a, b) => a - b),
    Array.from({ length: 14 }, (_, i) => i + 1),
    `expected each of posts 1..14 exactly once, got ${indexes.join(",")}`,
  );
  assert.equal(new Set(indexes).size, 14, `duplicate post index in ${indexes.join(",")}`);

  for (const { cell, chosen: c } of cells) {
    const [date, hour] = cell.split(" ");
    assert.equal(c.date, date, `${cell}: key date must be the cell date`);
    assert.equal(c.slot, Number(hour.slice(0, 2)) < 12 ? 0 : 1, `${cell}: slot must follow the Asia/Shanghai hour`);
    assert.equal(c.index, (DATES.indexOf(date) * 2) + c.slot + 1, `${cell}: post index must be day*2+slot+1`);
  }
});

test("10:00 and 13:00 on the same date land in different slots and different posts", () => {
  const date = "2026-12-13";
  const morning = chosen(run({ INDIE_FAKE_DATE: date, INDIE_FAKE_HOUR: "10" }), "10:00");
  const afternoon = chosen(run({ INDIE_FAKE_DATE: date, INDIE_FAKE_HOUR: "13" }), "13:00");
  assert.notEqual(morning.slot, afternoon.slot, "slots must differ");
  assert.notEqual(morning.index, afternoon.index, "post indexes must differ");
  assert.deepEqual([morning.slot, afternoon.slot], [0, 1]);
});

test("05:00 UTC with a UTC host clock still resolves to slot 1 of the same Shanghai date", () => {
  // 13:00 Asia/Shanghai == 05:00 UTC. Reading the host hour (5) used to yield slot 0, whose
  // idempotency key the 10:00 run had already written, so slot 2 exited silently.
  const result = run({ INDIE_FAKE_UTC: "2026-12-13T05:00:00Z" });
  assert.equal(result.status, 0, `exit ${result.status}: ${result.stderr}`);
  const c = chosen(result, "05:00Z");
  assert.equal(c.date, "2026-12-13");
  assert.equal(c.slot, 1, `05:00 UTC is 13:00 +08:00, must be slot 1, got ${c.slot}`);
  assert.equal(c.index, 12);
});

test("02:00 UTC is 10:00 Asia/Shanghai and resolves to slot 0", () => {
  const c = chosen(run({ INDIE_FAKE_UTC: "2026-12-13T02:00:00Z" }), "02:00Z");
  assert.equal(c.date, "2026-12-13");
  assert.equal(c.slot, 0);
  assert.equal(c.index, 11);
});

test("every rendered post carries exactly one owned-site footer with its own campaign id", () => {
  const seen: number[] = [];
  for (const date of DATES) {
    for (const hour of HOURS) {
      const result = run({ INDIE_FAKE_DATE: date, INDIE_FAKE_HOUR: String(hour) });
      const c = chosen(result, `${date} ${hour}`);
      const line = footerLine(result.stdout);
      assert.ok(line.endsWith(`/daily?utm_source=telegram&utm_medium=channel&utm_campaign=w1_c${c.index}`) || line.endsWith(`/daily?utm_source=telegram&amp;utm_medium=channel&amp;utm_campaign=w1_c${c.index}`), `${date} ${hour}: footer must end with the tracked /daily URL, got ${line}`);

      const hosts = urlHosts(result.stdout);
      assert.ok(hosts.includes("indieradar.cc"), `${date} ${hour}: post#${c.index} has no indieradar.cc URL: ${hosts.join(",")}`);

      const footerUrl = new URL(footerLine(result.stdout.replace(/\n/g, "\u0000")).replace(/&amp;/g, "&").split("\u0000").find((l) => l.includes("📖 更多出海情报"))!.match(/https?:\/\/[^\s]+/)![0]);
      assert.equal(footerUrl.protocol, "https:");
      assert.equal(footerUrl.host, "indieradar.cc");
      assert.equal(footerUrl.pathname, "/daily");
      assert.equal(footerUrl.searchParams.get("utm_source"), "telegram");
      assert.equal(footerUrl.searchParams.get("utm_medium"), "channel");
      assert.equal(footerUrl.searchParams.get("utm_campaign"), `w1_c${c.index}`);
      assert.ok(!result.stdout.includes("/items/"), `${date} ${hour}: must not invent an /items/<id> link`);
      seen.push(c.index);
    }
  }
  assert.equal(new Set(seen).size, 14, "all 14 posts must carry a footer");
});

test("SITE_URL drives the footer host and trailing slashes are trimmed", () => {
  const result = run({ INDIE_FAKE_DATE: "2026-12-13", INDIE_FAKE_HOUR: "10", SITE_URL: "https://radar.example/" });
  assert.equal(result.status, 0, `exit ${result.status}: ${result.stderr}`);
  const hosts = urlHosts(result.stdout);
  assert.ok(hosts.includes("radar.example"), `expected radar.example, got ${hosts.join(",")}`);
  assert.ok(!hosts.includes("indieradar.cc"), "SITE_URL must replace the default host");
  assert.ok(!result.stdout.includes("radar.example//daily"), "double slash must not appear");
});

test("a key already in the state file prints nothing and sends nothing", () => {
  const result = run(
    { INDIE_FAKE_DATE: "2026-12-13", INDIE_FAKE_HOUR: "13" },
    { sent: ["2026-12-13#slot1"] },
  );
  assert.equal(result.status, 0, `repeat run must exit 0, got ${result.status}: ${result.stderr}`);
  assert.equal(result.stdout, "", `repeat run must print nothing, got ${JSON.stringify(result.stdout)}`);
  assert.equal(result.stderr, "", `repeat run must not log, got ${JSON.stringify(result.stderr)}`);
});

test("dry runs never reach the send path, so no request goes to api.telegram.org", () => {
  const source = readFileSync(SCRIPT, "utf8");
  const dryRunAt = source.indexOf("INDIE_DRY_RUN");
  const sendAt = source.indexOf("api.telegram.org");
  assert.ok(dryRunAt !== -1 && sendAt !== -1, "script must keep both a dry-run branch and the send call");
  assert.ok(dryRunAt < sendAt, "the dry-run branch must come before the send call");

  // The token path does not exist: a run that reached the token read would exit non-zero.
  const result = run({ INDIE_FAKE_DATE: "2026-12-13", INDIE_FAKE_HOUR: "10" });
  assert.equal(result.status, 0, `dry run must not need the bot token, got ${result.status}: ${result.stderr}`);
  assert.ok(result.stdout.includes("[DRY]"), "dry run must report what it would send");
  assert.ok(!/^\s*\{.*"ok"\s*:/m.test(result.stdout), "no Telegram API response may appear in dry output");
});

test("the live state file is untouched by this test file", () => {
  const before = existsSync(LIVE_STATE) ? `${statSync(LIVE_STATE).mtimeMs}:${readFileSync(LIVE_STATE, "utf8")}` : "absent";
  run({ INDIE_FAKE_DATE: "2026-12-13", INDIE_FAKE_HOUR: "10" });
  const after = existsSync(LIVE_STATE) ? `${statSync(LIVE_STATE).mtimeMs}:${readFileSync(LIVE_STATE, "utf8")}` : "absent";
  assert.equal(after, before, "tests must write state only to their own temporary file");
});
