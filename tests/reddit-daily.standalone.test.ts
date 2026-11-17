import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync, readdirSync, rmSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import * as redditDaily from "../scripts/reddit-daily.ts";

const TEST_TITLE = "[Indie Radar Daily] Top Signals Test Title";
const TEST_BODY = "## Test Body Content\n1. Project Alpha\n2. Project Beta";

// The task relay is how a real task reaches the Mac. A test run must leave it untouched, so every test
// here runs behind RELAY_DRY_RUN=1 and reads the relay's own state before and after.
const RELAY_DIR = join(homedir(), ".hermes/data/task-relay");
const RELAY_QUEUE = join(RELAY_DIR, "queue");
const RELAY_LOG = join(RELAY_DIR, "relay.log");

/** Lines of the relay log that name this test's title: the count a leaked delivery would raise. */
function relayTitleCount(): number {
  if (!existsSync(RELAY_LOG)) return 0;
  return readFileSync(RELAY_LOG, "utf8").split("\n").filter((line) => line.includes(TEST_TITLE)).length;
}

/** Files waiting in the relay queue: a leaked delivery would add one. */
function relayQueueEntries(): string[] {
  if (!existsSync(RELAY_QUEUE)) return [];
  return readdirSync(RELAY_QUEUE).sort();
}

test("reddit-daily does NOT contain dispatchPostToMac or browser submission logic", () => {
  // @ts-expect-error verifying dispatchPostToMac was removed
  assert.strictEqual(redditDaily.dispatchPostToMac, undefined, "dispatchPostToMac must be removed");

  const fileContent = readFileSync(join(import.meta.dirname, "../scripts/reddit-daily.ts"), "utf8");
  assert.ok(!fileContent.includes("dispatchPostToMac"), "Source file must not contain dispatchPostToMac");
  assert.ok(!fileContent.includes("shreddit-composer"), "Source file must not contain shreddit-composer");
  assert.ok(!fileContent.includes("r-post-form-submit-button"), "Source file must not contain browser submit button logic");
});

test("pushDraftToSuperProductivity creates draft file and pushes task via agent-push-task", (t) => {
  assert.strictEqual(typeof (redditDaily as any).pushDraftToSuperProductivity, "function", "pushDraftToSuperProductivity must be exported");

  process.env.RELAY_DRY_RUN = "1";
  const draftDir = mkdtempSync(join(tmpdir(), "reddit-daily-draft-"));
  t.after(() => {
    rmSync(draftDir, { recursive: true, force: true });
    delete process.env.RELAY_DRY_RUN;
  });

  const relayTitlesBefore = relayTitleCount();
  const relayQueueBefore = relayQueueEntries();

  const res = (redditDaily as any).pushDraftToSuperProductivity(TEST_TITLE, TEST_BODY, { draftDir });
  assert.strictEqual(res.ok, true, `Push should succeed: ${res.error}`);
  assert.ok(existsSync(res.draftPath), `Draft file ${res.draftPath} should exist`);
  assert.ok(res.draftPath.startsWith(draftDir), `Draft file ${res.draftPath} must land in the injected draftDir`);

  const fileText = readFileSync(res.draftPath, "utf8");
  assert.ok(fileText.includes(TEST_TITLE), "Draft file must contain title");
  assert.ok(fileText.includes(TEST_BODY), "Draft file must contain body");

  // Negative gate: the dry-run boundary kept the delivery away from the Mac.
  assert.deepStrictEqual(relayQueueEntries(), relayQueueBefore, "No new file may appear in the task-relay queue");
  assert.strictEqual(relayTitleCount(), relayTitlesBefore, "The relay log must not gain a line naming this test's title");
});

test("pushDraftToSuperProductivity hands the task to the injected delivery callback", (t) => {
  process.env.RELAY_DRY_RUN = "1";
  const draftDir = mkdtempSync(join(tmpdir(), "reddit-daily-draft-"));
  t.after(() => {
    rmSync(draftDir, { recursive: true, force: true });
    delete process.env.RELAY_DRY_RUN;
  });

  const calls: Array<{ title: string; notes: string; project: string }> = [];
  const res = (redditDaily as any).pushDraftToSuperProductivity(TEST_TITLE, TEST_BODY, {
    draftDir,
    pushTask: (title: string, notes: string, project: string) => {
      calls.push({ title, notes, project });
      return { ok: true };
    },
  });

  assert.strictEqual(res.ok, true, `Push should succeed: ${res.error}`);
  assert.strictEqual(calls.length, 1, "The injected callback must be called exactly once");
  assert.strictEqual(calls[0].title, `【Reddit手发】${TEST_TITLE}`);
  assert.strictEqual(calls[0].project, "Reddit");
  assert.ok(calls[0].notes.includes(TEST_BODY), "Task notes must carry the draft body");

  // A delivery failure must surface as a failed push, not a silent success.
  const failed = (redditDaily as any).pushDraftToSuperProductivity(TEST_TITLE, TEST_BODY, {
    draftDir,
    pushTask: () => ({ ok: false, error: "relay offline" }),
  });
  assert.strictEqual(failed.ok, false);
  assert.strictEqual(failed.error, "relay offline");
});
