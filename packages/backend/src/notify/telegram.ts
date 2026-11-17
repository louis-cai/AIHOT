import { readFileSync, existsSync } from "node:fs";
import { sql } from "../db.ts";
import { config } from "../config.ts";
import { GATE_OFF_REASON, liveSendAllowed, suppressed } from "./live-gate.ts";

let token: string | null = null;
try {
  if (existsSync("/home/louis/.keys/telegram_indie_radar_bot_token")) {
    token = readFileSync("/home/louis/.keys/telegram_indie_radar_bot_token", "utf8").trim();
  }
} catch (e) {}

export interface TelegramPostOptions {
  chatId: string | number;
  titleZh: string;
  summaryZh: string;
  reasonZh?: string | null;
  tags?: string[];
  url?: string | null;
  itemUrl?: string | null;
  apiEndpoint?: string;
}

export function formatTelegramPost(opts: TelegramPostOptions): string {
  const parts: string[] = [];
  
  // Title
  parts.push(`🚀 *${escapeMarkdown(opts.titleZh)}*`);
  parts.push("");
  
  // Body (summaryZh already contains 4 sections: 这是什么, 商业逻辑, 技术状态, 体验)
  parts.push(escapeMarkdown(opts.summaryZh));
  
  // Reason / Insight
  if (opts.reasonZh) {
    parts.push("");
    parts.push(`💡 *速评*：${escapeMarkdown(opts.reasonZh)}`);
  }
  
  // Tags
  const tagsFormatted = (opts.tags ?? [])
    .filter(t => t && t !== "其他")
    .map(t => `#${t.replace(/[\s\/-]+/g, "_")}`)
    .slice(0, 3)
    .join(" ");

  if (tagsFormatted) {
    parts.push("");
    parts.push(tagsFormatted);
  }

  // Link
  if (opts.url) {
    parts.push("");
    parts.push(`🔗 体验/源码：${opts.url}`);
  }

  // Item page on the web (replaces the native "Leave a comment" button)
  if (opts.itemUrl) {
    parts.push("");
    parts.push(`📖 完整情报：${opts.itemUrl}`);
  }
  
  // Referral footer
  parts.push("");
  parts.push("📡 订阅频道：@IndieRadarPro");

  return parts.join("\n");
}

function escapeMarkdown(text: string): string {
  // Telegram MarkdownV1 escapes
  return text.replace(/([_*`\[])/g, "\\$1");
}

export function buildTelegramPayload(opts: TelegramPostOptions): Record<string, unknown> {
  const text = formatTelegramPost(opts);
  const payload: Record<string, unknown> = {
    chat_id: opts.chatId,
    text,
    parse_mode: "Markdown",
    disable_web_page_preview: false,
  };
  if (opts.itemUrl) {
    payload.reply_markup = {
      inline_keyboard: [[{ text: "🌐 完整情报与讨论", url: opts.itemUrl }]],
    };
  }
  return payload;
}

/** The host of a URL in lower case, or null when it is not a URL we can read. */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
}

/** Whether a card's item address points at this site (SITE_URL), not merely at some URL. */
export function onSiteHost(itemUrl: string, siteUrl: string = config.siteUrl): boolean {
  const host = hostOf(itemUrl);
  return host !== null && host === hostOf(siteUrl);
}

export async function sendTelegramPost(opts: TelegramPostOptions): Promise<{ ok: boolean; messageId?: number; error?: string; suppressed?: boolean; reason?: string }> {
  // First gate: this process may not send at all unless it was started with NOTIFY_LIVE=1.
  if (!liveSendAllowed()) return suppressed("telegram", GATE_OFF_REASON);

  // Second gate: the card may only link to this site. A foreign host means a stale SITE_URL or a fixture
  // address, and such a card must not reach the public channel.
  if (opts.itemUrl && !onSiteHost(opts.itemUrl)) {
    const gate = suppressed("telegram", `itemUrl host ${hostOf(opts.itemUrl)} is not the site host ${hostOf(config.siteUrl)}`);
    return { ok: false, error: gate.reason };
  }

  if (!token && !opts.apiEndpoint) {
    return { ok: false, error: "Missing Telegram Bot Token in ~/.keys/telegram_indie_radar_bot_token" };
  }

  const endpoint = opts.apiEndpoint ?? `https://api.telegram.org/bot${token}/sendMessage`;
  const payload = buildTelegramPayload(opts);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const json = (await res.json()) as { ok: boolean; result?: { message_id: number }; description?: string };
    if (json.ok && json.result) {
      return { ok: true, messageId: json.result.message_id };
    }
    return { ok: false, error: json.description ?? "Unknown error" };
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
}

export async function ensureTelegramNotifyTarget(db: any = sql): Promise<void> {
  await db`
    INSERT INTO notify_targets (key, purpose, kind, enabled, note)
    VALUES ('telegram-content', 'content', 'log', true, 'Telegram @IndieRadarPro')
    ON CONFLICT (key) DO UPDATE SET enabled = true
  `;
}

export async function recordTelegramDelivery(
  params: {
    articleId: string;
    dedupeKey: string;
    status: "sent" | "skipped" | "failed";
    sentAt?: Date | null;
  },
  db: any = sql
): Promise<void> {
  await ensureTelegramNotifyTarget(db);
  if (params.status === "sent") {
    await db`
      INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status, sent_at)
      VALUES ('telegram-content', 'selected', ${params.articleId}, ${params.dedupeKey}, 'sent', ${params.sentAt ?? new Date()})
      ON CONFLICT (target_key, dedupe_key) DO NOTHING
    `;
  } else {
    await db`
      INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status)
      VALUES ('telegram-content', 'selected', ${params.articleId}, ${params.dedupeKey}, ${params.status})
      ON CONFLICT (target_key, dedupe_key) DO NOTHING
    `;
  }
}
