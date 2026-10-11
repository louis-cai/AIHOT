import { readFileSync, existsSync } from "node:fs";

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
  
  // Tags & Links
  const tagsFormatted = (opts.tags ?? [])
    .filter(t => t && t !== "其他")
    .map(t => `#${t.replace(/[\s\/-]+/g, "_")}`)
    .slice(0, 3)
    .join(" ");

  parts.push("");
  if (tagsFormatted) {
    parts.push(tagsFormatted);
  }
  
  return parts.join("\n");
}

function escapeMarkdown(text: string): string {
  // Telegram MarkdownV1 escapes
  return text.replace(/([_*`\[])/g, "\\$1");
}

export async function sendTelegramPost(opts: TelegramPostOptions): Promise<{ ok: boolean; messageId?: number; error?: string }> {
  if (!token) {
    return { ok: false, error: "Missing Telegram Bot Token in ~/.keys/telegram_indie_radar_bot_token" };
  }

  const text = formatTelegramPost(opts);
  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;

  const payload: Record<string, unknown> = {
    chat_id: opts.chatId,
    text,
    parse_mode: "Markdown",
    disable_web_page_preview: false,
  };

  if (opts.url) {
    payload.reply_markup = {
      inline_keyboard: [
        [
          { text: "🔗 直达体验 / 源码", url: opts.url }
        ]
      ]
    };
  }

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
