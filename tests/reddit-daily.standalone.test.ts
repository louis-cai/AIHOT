import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import * as redditDaily from "../scripts/reddit-daily.ts";

test("reddit-daily does NOT contain dispatchPostToMac or browser submission logic", () => {
  // @ts-expect-error verifying dispatchPostToMac was removed
  assert.strictEqual(redditDaily.dispatchPostToMac, undefined, "dispatchPostToMac must be removed");

  const fileContent = readFileSync(join(import.meta.dirname, "../scripts/reddit-daily.ts"), "utf8");
  assert.ok(!fileContent.includes("dispatchPostToMac"), "Source file must not contain dispatchPostToMac");
  assert.ok(!fileContent.includes("shreddit-composer"), "Source file must not contain shreddit-composer");
  assert.ok(!fileContent.includes("r-post-form-submit-button"), "Source file must not contain browser submit button logic");
});

test("pushDraftToSuperProductivity creates draft file and pushes task via agent-push-task", () => {
  assert.strictEqual(typeof (redditDaily as any).pushDraftToSuperProductivity, "function", "pushDraftToSuperProductivity must be exported");

  const todayStr = new Date().toISOString().split("T")[0];
  const draftPath = join(process.cwd(), `data/reddit-drafts/draft-${todayStr}.md`);

  const testTitle = "[Indie Radar Daily] Top Signals Test Title";
  const testBody = "## Test Body Content\n1. Project Alpha\n2. Project Beta";

  const res = (redditDaily as any).pushDraftToSuperProductivity(testTitle, testBody);
  assert.strictEqual(res.ok, true, `Push should succeed: ${res.error}`);
  assert.ok(existsSync(res.draftPath), `Draft file ${res.draftPath} should exist`);

  const fileText = readFileSync(res.draftPath, "utf8");
  assert.ok(fileText.includes(testTitle), "Draft file must contain title");
  assert.ok(fileText.includes(testBody), "Draft file must contain body");
});
