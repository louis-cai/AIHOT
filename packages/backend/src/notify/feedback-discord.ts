import { GATE_OFF_REASON, liveSendAllowed, suppressed } from "./live-gate.ts";

export const DISCORD_FEEDBACK_CHANNEL_ID = "1561955776686333992";

export interface FeedbackDiscordPayload {
  id: number;
  content: string;
  email: string | null;
  page_url: string | null;
  created_at: Date;
}

export interface SendFeedbackDiscordOptions {
  apiBase?: string;
  channelId?: string;
}

export async function sendFeedbackToDiscord(
  fb: FeedbackDiscordPayload,
  options?: SendFeedbackDiscordOptions
): Promise<{ ok: boolean; error?: string; suppressed?: boolean; reason?: string }> {
  // Denied by default: a test run must not post into the feedback channel.
  if (!liveSendAllowed()) return suppressed("discord-feedback", GATE_OFF_REASON);

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token || !token.trim()) {
    return { ok: true, error: "no_token" };
  }

  const channelId = options?.channelId ?? process.env.DISCORD_FEEDBACK_CHANNEL_ID ?? DISCORD_FEEDBACK_CHANNEL_ID;
  const apiBase = (options?.apiBase ?? process.env.DISCORD_API_BASE ?? "https://discord.com/api/v10").replace(/\/+$/, "");
  const url = `${apiBase}/channels/${channelId}/messages`;

  const payload = {
    embeds: [
      {
        title: `🔔 新反馈 #${fb.id}`,
        description: fb.content.slice(0, 2000),
        color: 6514929, // Electric Indigo #6366f1
        fields: [
          {
            name: "📧 邮箱",
            value: fb.email?.trim() || "未提供",
            inline: true,
          },
          {
            name: "🔗 页面",
            value: fb.page_url?.trim() || "未提供",
            inline: true,
          },
        ],
        footer: {
          text: "Indie Radar · 用户反馈实时推送",
        },
        timestamp: fb.created_at.toISOString(),
      },
    ],
  };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bot ${token.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (res.status === 200 || res.status === 204) {
      return { ok: true };
    }

    const body = await res.text();
    console.error(`[Feedback Discord] Discord API returned ${res.status}:`, body);
    return { ok: false, error: body };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error("[Feedback Discord] Network error sending feedback to Discord:", errorMsg);
    return { ok: false, error: errorMsg };
  }
}
