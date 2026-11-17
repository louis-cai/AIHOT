import { readFileSync, existsSync } from "node:fs";
import { siteUrl } from "../publication/links.ts";
import { GATE_OFF_REASON, liveSendAllowed, suppressed } from "./live-gate.ts";

let webhookUrl: string | null = null;
try {
  if (existsSync("/home/louis/.keys/discord_indie_radar_webhook")) {
    webhookUrl = readFileSync("/home/louis/.keys/discord_indie_radar_webhook", "utf8").trim();
  }
} catch (e) {}

/** Night silence in Asia/Shanghai (UTC+8): 23:00 to 08:30 */
export function isNightSilence(now = new Date()): boolean {
  const beijingTime = new Date(now.getTime() + 8 * 3600_000);
  const hour = beijingTime.getUTCHours();
  const minute = beijingTime.getUTCMinutes();
  return hour >= 23 || hour < 8 || (hour === 8 && minute < 30);
}

export interface DiscordPostOptions {
  titleZh: string;
  summaryZh: string;
  reasonZh?: string | null;
  url?: string | null;
  bypassNightSilence?: boolean;
}

export async function sendDiscordPost(opts: DiscordPostOptions): Promise<{ ok: boolean; status?: number; error?: string; skipped?: boolean; suppressed?: boolean; reason?: string }> {
  // Denied by default, before any business rule: a process without NOTIFY_LIVE=1 never reaches the webhook.
  if (!liveSendAllowed()) return suppressed("discord", GATE_OFF_REASON);

  if (!opts.bypassNightSilence && isNightSilence()) {
    console.log("[Discord] Night silence active (23:00-08:30 Asia/Shanghai); skipping push.");
    return { ok: true, skipped: true, error: "Night silence active (23:00-08:30 Asia/Shanghai)" };
  }

  if (!webhookUrl) {
    return { ok: false, error: "Missing Discord Webhook URL in ~/.keys/discord_indie_radar_webhook" };
  }

  const fields = [];
  if (opts.reasonZh) {
    fields.push({
      name: "💡 速评",
      value: opts.reasonZh,
      inline: false
    });
  }

  const payload = {
    username: "Indie Radar",
    avatar_url: siteUrl("/icon-192.png"),
    embeds: [
      {
        title: `🚀 ${opts.titleZh}`,
        url: opts.url || siteUrl("/"),
        description: opts.summaryZh,
        fields,
        color: 6514929, // Electric Indigo #6366f1
        footer: {
          text: "Indie Radar · 出海与独立开发情报站",
          icon_url: siteUrl("/icon.png")
        },
        timestamp: new Date().toISOString()
      }
    ]
  };

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) IndieRadar/1.0"
      },
      body: JSON.stringify(payload)
    });

    if (res.status === 204 || res.status === 200) {
      return { ok: true, status: res.status };
    }
    const txt = await res.text();
    return { ok: false, status: res.status, error: txt };
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
}
