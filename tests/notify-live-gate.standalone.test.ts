// The live-send gate: a process that was not started with NOTIFY_LIVE=1 sends nothing, and the Telegram
// sender also refuses a card whose item address is not this site. Every assertion counts the requests the
// stub fetch actually received, so a sender that "returns suppressed" but still calls the network fails.
import assert from "node:assert/strict";
import { after, test } from "node:test";

import { config } from "@aihot/backend/config";
import { itemUrl } from "@aihot/backend/publication/links";
import { GATE_OFF_REASON, liveSendAllowed, LIVE_SEND_ENV } from "@aihot/backend/notify/live-gate";
import { sendTelegramPost } from "@aihot/backend/notify/telegram";
import { sendDiscordPost } from "@aihot/backend/notify/discord";
import { postTweetToTwitter, postTweetViaBuffer } from "@aihot/backend/notify/x";
import { postWebhook, sendAlert } from "@aihot/backend/notify/feishu";
import { sendFeedbackToDiscord } from "@aihot/backend/notify/feedback-discord";

const realFetch = globalThis.fetch;
let requests: Array<{ url: string; body: string }> = [];

/** Replaces the transport with a counter: every call it receives is one a real send would have made. */
function stubFetch(answer: () => Response = () => Response.json({ ok: true, result: { message_id: 424242 } })): void {
  requests = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(input instanceof Request ? input.url : input), body: String(init?.body ?? "") });
    return answer();
  }) as typeof fetch;
}

/** Collects the gate's stderr lines, so a refusal must say what it refused. */
function captureStderr(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const real = console.error;
  console.error = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  return { lines, restore: () => { console.error = real; } };
}

const POST = {
  chatId: "@IndieRadarPro",
  titleZh: "标题3-mwkbcwhya476u",
  summaryZh: "【这是什么】测试卡片",
  reasonZh: "回归测试",
  url: "https://example.com/ops-mwkbcwhya476u",
  itemUrl: itemUrl("ops-mwkbcwhya476u"),
};

after(() => {
  globalThis.fetch = realFetch;
});

test("NOTIFY_LIVE unset: sendTelegramPost sends nothing and reports suppression", async (t) => {
  delete process.env[LIVE_SEND_ENV];
  stubFetch();
  const stderr = captureStderr();
  try {
    assert.equal(liveSendAllowed(), false, "an unset variable is a refusal");
    const res = await sendTelegramPost(POST);

    assert.equal(requests.length, 0, "the sender must not call the network while the gate is shut");
    assert.equal(res.ok, true, "the business flow keeps its success shape");
    assert.equal(res.suppressed, true);
    assert.equal(res.reason, GATE_OFF_REASON);
    assert.equal(res.messageId, undefined, "no message id exists for a send that did not happen");

    assert.equal(stderr.lines.length, 1, "exactly one line says the send was suppressed");
    assert.equal(stderr.lines[0], `[notify] telegram suppressed: ${GATE_OFF_REASON}`);
    t.diagnostic(`stderr: ${stderr.lines[0]}`);
  } finally {
    stderr.restore();
  }
});

test("any value other than 1 keeps the gate shut", async () => {
  for (const value of ["", "0", "true", "yes", " 1"]) {
    process.env[LIVE_SEND_ENV] = value;
    stubFetch();
    const res = await sendTelegramPost(POST);
    assert.equal(liveSendAllowed(), false, `NOTIFY_LIVE=${JSON.stringify(value)} must not open the gate`);
    assert.equal(requests.length, 0, `NOTIFY_LIVE=${JSON.stringify(value)} sent a request`);
    assert.equal(res.suppressed, true);
  }
  delete process.env[LIVE_SEND_ENV];
});

test("NOTIFY_LIVE=1 with a stub endpoint: the sender makes exactly one request", async (t) => {
  process.env[LIVE_SEND_ENV] = "1";
  const endpoint = "https://telegram.stub.invalid/botTEST/sendMessage";
  stubFetch(() => Response.json({ ok: true, result: { message_id: 424242 } }));
  try {
    assert.equal(liveSendAllowed(), true);
    const res = await sendTelegramPost({ ...POST, apiEndpoint: endpoint });

    assert.equal(requests.length, 1, "an open gate sends once");
    assert.equal(requests[0]!.url, endpoint);
    assert.match(requests[0]!.body, /"chat_id":"@IndieRadarPro"/);
    assert.equal(res.ok, true);
    assert.equal(res.suppressed, undefined, "a real send is not marked suppressed");
    assert.equal(res.messageId, 424242);
    t.diagnostic(`fetch #1 -> ${requests[0]!.url} (message_id ${res.messageId})`);
  } finally {
    delete process.env[LIVE_SEND_ENV];
  }
});

test("an item address on a foreign host is refused even with the gate open", async (t) => {
  process.env[LIVE_SEND_ENV] = "1";
  stubFetch();
  const stderr = captureStderr();
  try {
    const siteHost = new URL(config.siteUrl).host;
    assert.notEqual(siteHost, "example.com", "the fixture host must differ from the configured site");
    const res = await sendTelegramPost({ ...POST, itemUrl: "https://example.com/ops-mwkbcwhya476u" });

    assert.equal(requests.length, 0, "a card pointing at another site must not reach the channel");
    assert.equal(res.ok, false);
    assert.equal(res.error, `itemUrl host example.com is not the site host ${siteHost}`);
    assert.equal(stderr.lines.length, 1);
    assert.match(stderr.lines[0]!, /^\[notify\] telegram suppressed: itemUrl host example\.com is not the site host /);
    t.diagnostic(`stderr: ${stderr.lines[0]}`);
  } finally {
    stderr.restore();
    delete process.env[LIVE_SEND_ENV];
  }
});

test("every outbound sender refuses while the gate is shut", async (t) => {
  delete process.env[LIVE_SEND_ENV];
  stubFetch();
  const stderr = captureStderr();
  process.env.FEISHU_INTERNAL_ENABLED = "true";
  process.env.FEISHU_ALERT_CHAT_ID = "oc_regression_test";
  process.env.DISCORD_BOT_TOKEN = "fictional-token";
  try {
    assert.equal((await sendDiscordPost({ titleZh: "标题3", summaryZh: "摘要" })).suppressed, true);
    assert.equal((await postTweetViaBuffer({ channelId: "channel", text: "text", token: "token", apiEndpoint: "https://buffer.stub.invalid/graphql" })).suppressed, true);
    assert.equal((await postTweetToTwitter("text", { bearer_token: "fictional" }, "https://x.stub.invalid/2/tweets")).suppressed, true);
    assert.equal(await sendAlert("测试告警", ["不应发出"]), "disabled", "no chat message was sent");
    assert.deepEqual(
      { ...(await postWebhook("https://feishu.stub.invalid/hook", {})) },
      { status: "skipped", body: GATE_OFF_REASON, suppressed: true },
      "a content webhook is skipped, not recorded as sent"
    );
    assert.equal(
      (await sendFeedbackToDiscord({ id: 1, content: "反馈", email: null, page_url: null, created_at: new Date() })).suppressed,
      true
    );

    assert.equal(requests.length, 0, "no sender may call the network while the gate is shut");
    assert.deepEqual(
      stderr.lines,
      ["discord", "x", "x", "feishu", "feishu-webhook", "discord-feedback"].map((channel) => `[notify] ${channel} suppressed: ${GATE_OFF_REASON}`),
      "one line per refused send, naming the channel"
    );
    for (const line of stderr.lines) t.diagnostic(line);
  } finally {
    stderr.restore();
    delete process.env.FEISHU_INTERNAL_ENABLED;
    delete process.env.FEISHU_ALERT_CHAT_ID;
    delete process.env.DISCORD_BOT_TOKEN;
  }
});
