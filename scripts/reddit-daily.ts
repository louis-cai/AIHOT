import { sql } from "@aihot/backend/db";
import { config } from "@aihot/backend/config";
import { sendDiscordPost } from "@aihot/backend/notify/discord";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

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
   *Curated daily by [Indie Radar](${config.siteUrl}) · Telegram channel: @IndieRadarPro*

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

      const json = (await res.json()) as any;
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

// 3. Push draft to Super Productivity for manual posting

/** What the delivery step reports back: the same shape `agent-push-task` produces (exit status or spawn error). */
export interface PushTaskResult {
  ok: boolean;
  error?: string;
}

/** The delivery step: hands a task to Super Productivity through the task relay. */
export type PushTask = (title: string, notes: string, project: string) => PushTaskResult;

export interface PushDraftOptions {
  /** Directory that receives `draft-<date>.md`. Default: `<cwd>/data/reddit-drafts`. */
  draftDir?: string;
  /** Delivery callback. Default: `agent-push-task` through the task relay, unless RELAY_DRY_RUN=1. */
  pushTask?: PushTask;
}

/**
 * The production delivery step. RELAY_DRY_RUN=1 turns it into a no-op that reports success, so a test run
 * cannot reach the Mac; any other value keeps the real relay call.
 */
export function defaultPushTask(title: string, notes: string, project: string): PushTaskResult {
  if (process.env.RELAY_DRY_RUN === "1") {
    console.log(`[Reddit Daily] RELAY_DRY_RUN=1: no task sent to Super Productivity (would be "${title}", project "${project}").`);
    return { ok: true };
  }

  const res = spawnSync("agent-push-task", [title, notes, project], {
    encoding: "utf8",
    env: { ...process.env, PATH: `/home/louis/.local/bin:${process.env.PATH || ""}` },
  });

  if (res.error) {
    return { ok: false, error: res.error.message };
  }
  if (res.status !== 0) {
    const errMsg = (res.stderr || res.stdout || "").trim() || `agent-push-task exited with code ${res.status}`;
    return { ok: false, error: errMsg };
  }

  return { ok: true };
}

export function pushDraftToSuperProductivity(
  title: string,
  body: string,
  options: PushDraftOptions = {},
): { ok: boolean; draftPath: string; error?: string } {
  const todayStr = new Date().toISOString().split("T")[0];
  const draftDir = options.draftDir ? resolve(options.draftDir) : resolve(process.cwd(), "data/reddit-drafts");
  const pushTask = options.pushTask ?? defaultPushTask;
  mkdirSync(draftDir, { recursive: true });
  const draftPath = join(draftDir, `draft-${todayStr}.md`);

  const draftContent = `# ${title}\n\n${body}\n`;
  writeFileSync(draftPath, draftContent, "utf8");

  const taskTitle = `【Reddit手发】${title}`;
  const taskNotes = `建议发布版块: r/SideProject (https://www.reddit.com/r/SideProject/submit) 或个人主页\n\n---\n${body}`;

  console.log(`[Reddit Daily] Saved draft to ${draftPath}`);
  console.log(`[Reddit Daily] Pushing task "${taskTitle}" to Super Productivity (project: Reddit)...`);

  const res = pushTask(taskTitle, taskNotes, "Reddit");

  if (!res.ok) {
    return { ok: false, draftPath, error: res.error ?? "task delivery failed" };
  }

  return { ok: true, draftPath };
}

// 4. Record delivery in postgres
export async function recordDelivery(articleIds: string[], note: string, status = "draft_pushed"): Promise<void> {
  const todayStr = new Date().toISOString().split("T")[0];
  await sql`
    INSERT INTO notify_targets (key, purpose, kind, enabled, note)
    VALUES ('reddit-daily', 'content', 'log', true, 'Reddit r/IndieRadar')
    ON CONFLICT (key) DO UPDATE SET enabled = true;
  `;
  for (const id of articleIds) {
    await sql`
      INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status, response, sent_at)
      VALUES ('reddit-daily', 'selected', ${id}, ${`reddit-${todayStr}-${id}`}, ${status}, ${note}, now())
      ON CONFLICT (target_key, dedupe_key) DO UPDATE SET status = ${status}, response = ${note}, updated_at = now();
    `;
  }
}

async function main() {
  const isPost = process.argv.includes("--post");
  const limitArg = process.argv.find((a: string) => a.startsWith("--limit="));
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
    await recordDelivery(articleIds, postUrl, "sent");
    console.log(`[Reddit Daily] Recorded delivery in PostgreSQL database for ${articleIds.length} items (status: sent).`);
    const dRes = await sendDiscordPost({
      titleZh: `Reddit 每日精选长帖已发布: ${items[0].title} 等`,
      summaryZh: `今日精选 ${items.length} 篇出海硬核信号已手动发布至 Reddit。\n\n🔗 帖子直达: ${postUrl}`,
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
    console.log("[Reddit Daily] Run with --post to push draft to Super Productivity.");
    process.exit(0);
  }

  console.log("[Reddit Daily] Pushing draft to Super Productivity...");
  const pushRes = pushDraftToSuperProductivity(post.title, post.body);

  if (!pushRes.ok) {
    console.error("[Reddit Daily] Push to Super Productivity failed:", pushRes.error);
    process.exit(1);
  }

  console.log("[Reddit Daily] Successfully pushed draft to Super Productivity!");
  console.log(`[Reddit Daily] Draft file: ${pushRes.draftPath}`);

  // Record in PostgreSQL deliveries with status 'draft_pushed'
  const articleIds = items.map(it => it.article_id);
  await recordDelivery(articleIds, pushRes.draftPath, "draft_pushed");
  console.log("[Reddit Daily] Recorded delivery in PostgreSQL database (status: draft_pushed).");

  // Mirror to Discord (respects 23:00-08:30 Asia/Shanghai night silence)
  const dRes = await sendDiscordPost({
    titleZh: `Reddit 每日草稿已推送到 Super Productivity`,
    summaryZh: `今日精选 ${items.length} 篇出海硬核信号已生成英文长帖草稿并推送到 Super Productivity (Reddit 项目)。\n\n📌 标题: ${post.title}\n📁 草稿归档: ${pushRes.draftPath}\n\n建议发布版块: r/SideProject 或个人主页，请于桌面端审阅后手动复制发布。`,
    url: "https://www.reddit.com/r/SideProject/submit",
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
