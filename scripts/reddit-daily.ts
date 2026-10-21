import { sql } from "@aihot/backend/db";
import { sendDiscordPost } from "@aihot/backend/notify/discord";
import { readFileSync, writeFileSync } from "fs";
import { execSync } from "child_process";

const MAC_IP = "100.105.119.57";
const MAC_USER = "cailu";
const BIFROST_URL = "http://127.0.0.1:8081/v1/chat/completions";

async function getBifrostKey(): Promise<string> {
  return readFileSync("/home/louis/.keys/bifrost_indie_radar_key", "utf8").trim();
}

export interface PublicationItem {
  article_id: string;
  title: string;
  original_title: string | null;
  score: number;
  category: string;
  url: string;
  summary: string;
  reason: string;
}

// 1. Fetch top candidates from PostgreSQL
export async function getTopDailySignals(limit = 4): Promise<PublicationItem[]> {
  const items = await sql<PublicationItem[]>`
    SELECT 
      p.article_id,
      p.title,
      p.original_title,
      p.score,
      p.category,
      p.url,
      p.summary,
      p.reason
    FROM publications p
    LEFT JOIN deliveries d ON d.target_key = 'reddit-daily' AND d.subject_id = p.article_id
    WHERE p.score >= 70
      AND p.visibility = 'public'
      AND d.subject_id IS NULL
    ORDER BY p.score DESC, p.timeline_at DESC
    LIMIT ${limit};
  `;
  return items;
}

// 2. Synthesize into high-signal English Reddit Markdown using Bifrost LLM
export async function generateRedditPost(items: PublicationItem[]): Promise<{ title: string; body: string }> {
  const key = await getBifrostKey();
  const todayStr = new Date().toISOString().split("T")[0];

  const promptInput = items.map((it, idx) => `
[Item ${idx + 1}]
Title: ${it.title}
Original Title: ${it.original_title || it.title}
Score: ${it.score} / 100
Category: ${it.category}
URL: ${it.url}
Summary: ${it.summary}
Key Takeaway / Reason: ${it.reason}
`).join("\n---\n");

  const systemPrompt = `You are the lead editor of "Indie Radar" (r/IndieRadar), a curated intelligence hub for indie hackers, software builders, and cross-border SaaS founders.
Your job is to transform raw curated tech & indie signals into an engaging, high-signal, authentic daily roundup post for Reddit.

Tone & Style Rules:
1. 100% natural, fluent English written by an experienced developer/founder. No corporate PR buzzwords or AI filler ("delve", "testament", "revolutionize").
2. Crisp, structured breakdown for each project:
   - 🛠 **[Project / Signal Name](Link)**
   - 💡 **What it does / The Core Problem** (1-2 punchy sentences)
   - ⚙️ **Tech & Open Source Status** (Architecture, stack, repo maturity)
   - 📈 **The Indie / Builder Angle** (Why it matters to developers or bootstrap founders)
3. End with an engaging open question to spark genuine technical discussion.
4. Reddit Safety & Link Rules (CRITICAL - Anti-Spam Gate):
   - NEVER include Telegram links ("t.me/...") - Reddit has a platform-wide hard ban on t.me domains. Use plain text: "Telegram: @IndieRadarPro" instead.
   - For website links, use clean Markdown.
   - Minimal footer:
   ---
   *Curated daily by [Indie Radar](https://radar.everythingisok.top) · Telegram channel: @IndieRadarPro*

Output strictly valid JSON with two fields:
{
  "title": "[Indie Radar Daily] Top Signals Today: <Short Catchy Hook of 2-3 main items> (Date)",
  "body": "<Complete Reddit Markdown content>"
}`;

  function cleanJsonString(str: string): string {
    try {
      return JSON.parse(`"${str}"`);
    } catch {
      return str
        .replace(/\\"/g, '"')
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, "\r")
        .replace(/\\t/g, "\t")
        .replace(/\\\\/g, "\\");
    }
  }

  function parseLlmOutput(content: string): { title: string; body: string } {
    if (!content || !content.trim()) {
      throw new Error("Empty content received from LLM");
    }
    let cleaned = content.trim();
    if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "").trim();
    }
    try {
      const parsed = JSON.parse(cleaned);
      if (parsed.title && parsed.body) {
        return { title: String(parsed.title).trim(), body: String(parsed.body).trim() };
      }
    } catch {
      // Proceed to fallback extraction
    }

    // Regex fallback: extract title
    let title = "";
    const titleMatch = cleaned.match(/"title"\s*:\s*"((?:\\.|[^"\\])*)"/s) || cleaned.match(/"title"\s*:\s*"([^"\n\r]+)/);
    if (titleMatch) {
      title = cleanJsonString(titleMatch[1]).trim();
    }

    // Regex fallback: extract body
    let body = "";
    const bodyMatch = cleaned.match(/"body"\s*:\s*"((?:\\.|[^"\\])*)"/s);
    if (bodyMatch) {
      body = cleanJsonString(bodyMatch[1]).trim();
    } else {
      // Truncated body match (no closing quote)
      const truncMatch = cleaned.match(/"body"\s*:\s*"([\s\S]*)$/);
      if (truncMatch) {
        const raw = truncMatch[1].replace(/["}\s]+$/, "");
        body = cleanJsonString(raw).trim();
      }
    }

    if (title && body) {
      return { title, body };
    }
    throw new Error(`Failed to parse or extract title and body from LLM output (len=${cleaned.length}): ${cleaned.slice(0, 200)}`);
  }

  // Model fallback chain: tier1 (attempt 1 & 2 with reasoning control) -> GLM/glm-4.7 (attempt 3)
  const attempts = [
    { model: "tier1", max_tokens: 8192, reasoning_effort: "low" },
    { model: "tier1", max_tokens: 8192, reasoning_effort: "none" },
    { model: "GLM/glm-4.7", max_tokens: 4096, reasoning_effort: undefined },
  ];

  let lastError: Error | null = null;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    try {
      console.log(`[Reddit Daily] Calling LLM (attempt ${i + 1}/${attempts.length}, model: ${attempt.model})...`);
      const payload: any = {
        model: attempt.model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Please generate today's Reddit digest (${todayStr}) from these top signals:\n\n${promptInput}` },
        ],
        response_format: { type: "json_object" },
        max_tokens: attempt.max_tokens,
        temperature: 0.3,
      };
      if (attempt.reasoning_effort) {
        payload.reasoning_effort = attempt.reasoning_effort;
      }

      const res = await fetch(BIFROST_URL, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Bifrost LLM request failed (${res.status}): ${errText}`);
      }

      const json = await res.json();
      const rawContent = json.choices[0]?.message?.content?.trim() || "";
      const finishReason = json.choices[0]?.finish_reason;
      if (!rawContent) {
        throw new Error(`Empty response content from LLM (finish_reason: ${finishReason})`);
      }

      const post = parseLlmOutput(rawContent);
      return post;
    } catch (err: any) {
      lastError = err;
      console.warn(`[Reddit Daily] LLM attempt ${i + 1} failed: ${err.message}`);
      if (i < attempts.length - 1) {
        await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
      }
    }
  }

  throw lastError || new Error("Failed to generate Reddit post after all retry attempts");
}

// 3. Dispatch to Mac Merrick via ego-browser
export async function dispatchPostToMac(title: string, body: string): Promise<{ ok: boolean; url?: string; output: string }> {
  // Test connectivity
  try {
    execSync(`ssh -o BatchMode=yes -o ConnectTimeout=5 ${MAC_USER}@${MAC_IP} "echo ping"`, { stdio: "ignore" });
  } catch (e) {
    return { ok: false, output: `Mac at ${MAC_IP} is not reachable via SSH.` };
  }

  const tempTaskFile = `/tmp/merrick_reddit_task_${Date.now()}.txt`;
  const taskPrompt = `你是 Merrick（Mac 端合伙人）。请使用本地 ego-browser skill 在 ego lite 中操作：

目标：在 Reddit 社区 r/IndieRadar 以 Markdown 模式发送今天的每日英文精选长帖：

1. 打开 https://www.reddit.com/r/IndieRadar/submit
2. 填写帖子标题（Title）：用 page.click 点击 textarea[name='title'] 后用 page.keyboard.type(title) 输入（不要用 fill，Reddit 的提交按钮只认真实键盘输入）：
${title}

3. 切换编辑器为 Markdown 模式（避免富文本把 Markdown 语法当纯文本显示）：
   - 在页面 DOM 执行：document.querySelector("shreddit-composer").mode = "markdown"
   - 等待 1 秒后，编辑器会变成 textarea。

4. 填写帖子正文（Markdown 源码）：
   - 定位 textarea（路径：shreddit-composer 的 shadowRoot → shreddit-markdown-composer 的 shadowRoot → textarea）。
   - 将下面整段内容写入 textarea.value 并派发 input 事件（bubbles: true, composed: true）：
${body}

5. 点击提交按钮并提取帖子 URL：
   - 提交按钮是自定义元素 r-post-form-submit-button，其 shadowRoot 里有 #inner-post-submit-button。
   - 点击前检查按钮的 disabled 属性，若为 false 直接 click() 提交。
   - 提交后轮询页面 URL（最多 30 秒）：
     a) 若 URL 包含 /comments/，直接提取为 postUrl。
     b) 若 URL 包含 created=t3_([a-zA-Z0-9]+)，从中提取出 postId，拼接出完整详情页 URL：https://www.reddit.com/r/IndieRadar/comments/\${postId}/ 并通过 page.goto 跳转到该详情页。
     注意：Reddit 提交后经常跳转回带有 ?created=t3_xxx 参数的社区列表页，必须优先匹配 created=t3_ 参数提取 post ID 并主动跳转，不要死等 /comments/！

6. 检查页面状态与 Mod Approve：
   - 确保当前已跳转在帖子详情页（URL 包含 /comments/）。
   - Reddit 使用 Shadow DOM，必须递归 shadowRoot 寻找 aria-label="Approve content" 的 button 执行 click()，确保该帖处于 APPROVED 正常展示状态。

7. 输出紧凑报告，必须包含：POST_URL: <完整URL>。
`;

  // Write prompt to Mac via SSH heredoc
  execSync(`ssh ${MAC_USER}@${MAC_IP} "cat > ${tempTaskFile}"`, { input: taskPrompt });

  // Run hermes chat on Mac with generous timeout buffer to allow wrap-up and memory cleanup
  try {
    const output = execSync(
      `ssh ${MAC_USER}@${MAC_IP} "export PATH=\\$HOME/.local/bin:\\$PATH; /Users/cailu/.hermes/hermes-agent/venv/bin/hermes chat --run-budget 300 -Q --query-file ${tempTaskFile} && rm -f ${tempTaskFile}"`,
      { encoding: "utf8", timeout: 900_000 }
    );
    const match = output.match(/https:\/\/www\.reddit\.com\/r\/IndieRadar\/comments\/[a-zA-Z0-9_/-]+/);
    const url = match ? match[0] : undefined;
    return { ok: true, url, output };
  } catch (e: any) {
    return { ok: false, output: e.stdout || e.message };
  }
}

// 4. Record delivery in postgres
export async function recordDelivery(articleIds: string[], note: string): Promise<void> {
  const todayStr = new Date().toISOString().split("T")[0];
  await sql`
    INSERT INTO notify_targets (key, purpose, kind, enabled, note)
    VALUES ('reddit-daily', 'content', 'log', true, 'Reddit r/IndieRadar')
    ON CONFLICT (key) DO UPDATE SET enabled = true;
  `;
  for (const id of articleIds) {
    await sql`
      INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status, response, sent_at)
      VALUES ('reddit-daily', 'selected', ${id}, ${`reddit-${todayStr}-${id}`}, 'sent', ${note}, now())
      ON CONFLICT (target_key, dedupe_key) DO NOTHING;
    `;
  }
}

async function main() {
  const isPost = process.argv.includes("--post");
  const limitArg = process.argv.find(a => a.startsWith("--limit="));
  const limit = limitArg ? parseInt(limitArg.split("=")[1], 10) : 3;

  console.log(`[Reddit Daily] Finding top ${limit} candidates (score >= 70)...`);
  const items = await getTopDailySignals(limit);

  if (items.length === 0) {
    console.log("[Reddit Daily] No new qualified items found today. Exiting.");
    process.exit(0);
  }

  console.log(`[Reddit Daily] Selected ${items.length} items:`);
  for (const it of items) {
    console.log(`  - [${it.score}] ${it.title}`);
  }

  const markPostedArg = process.argv.find((a: string) => a.startsWith("--mark-posted="));
  if (markPostedArg) {
    const postUrl = markPostedArg.split("=")[1];
    const articleIds = items.map(it => it.article_id);
    await recordDelivery(articleIds, postUrl);
    console.log(`[Reddit Daily] Recorded delivery in PostgreSQL database for ${articleIds.length} items.`);
    const dRes = await sendDiscordPost({
      titleZh: `Reddit 每日精选长帖已发布: ${items[0].title} 等`,
      summaryZh: `今日精选 ${items.length} 篇出海硬核信号已通过 Merrick 自动发布至 r/IndieRadar。\n\n🔗 帖子直达: ${postUrl}`,
      url: postUrl,
    });
    if (dRes.ok) {
      console.log("[Reddit Daily] Mirrored announcement to Discord.");
    }
    process.exit(0);
  }

  console.log("\n[Reddit Daily] Generating English digest via Bifrost LLM...");
  const post = await generateRedditPost(items);
  console.log(`\n=== Title ===\n${post.title}\n`);
  if (process.env.DEBUG) {
    console.log(`=== Body ===\n${post.body}\n`);
  }

  if (!isPost) {
    console.log("[Reddit Daily] Run with --post to dispatch to Mac Merrick & ego-browser.");
    process.exit(0);
  }

  console.log("[Reddit Daily] Dispatching post to Mac Merrick (ego lite)...");
  const dispatchRes = await dispatchPostToMac(post.title, post.body);

  if (!dispatchRes.ok) {
    console.error("[Reddit Daily] Dispatch failed:", dispatchRes.output);
    process.exit(1);
  }

  console.log("[Reddit Daily] Successfully posted!");
  console.log("Post URL:", dispatchRes.url || "Check output below");
  if (process.env.DEBUG) {
    console.log("Merrick output:\n", dispatchRes.output);
  }

  // Record in PostgreSQL deliveries
  const articleIds = items.map(it => it.article_id);
  await recordDelivery(articleIds, dispatchRes.url || "posted");
  console.log("[Reddit Daily] Recorded delivery in PostgreSQL database.");

  // Mirror to Discord (respects 23:00-08:30 Asia/Shanghai night silence)
  const dRes = await sendDiscordPost({
    titleZh: `Reddit 每日精选长帖已发布: ${post.title}`,
    summaryZh: `今日精选 ${items.length} 篇出海硬核信号已通过 Merrick 自动发布至 r/IndieRadar。\n\n🔗 帖子直达: ${dispatchRes.url || "https://www.reddit.com/r/IndieRadar/"}`,
    url: dispatchRes.url || "https://www.reddit.com/r/IndieRadar/",
  });
  if (dRes.skipped) {
    console.log("[Reddit Daily] Discord mirror skipped due to night silence (23:00-08:30 Asia/Shanghai).");
  } else if (dRes.ok) {
    console.log("[Reddit Daily] Mirrored announcement to Discord.");
  } else {
    console.error("[Reddit Daily] Failed to mirror to Discord:", dRes.error);
  }

  process.exit(0);
}

// Execute if called directly
if (process.argv[1]?.endsWith("reddit-daily.ts")) {
  main().catch(err => {
    console.error("[Reddit Daily] Fatal error:", err);
    process.exit(1);
  });
}
