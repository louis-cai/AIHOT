// A manual purge path for a channel incident: delete the given message ids from the public channel.
//
// Usage: npx tsx scripts/purge-telegram-posts.ts 153 154 155 [--chat @IndieRadarPro]
//
// The token comes from TELEGRAM_BOT_TOKEN, else from the credential file the senders already read. Each id
// gets one line: the deleted ones, and the ones the Bot API refused with its own reason. Exit code 1 means
// at least one id was not deleted, 2 means the command could not run.
import { existsSync, readFileSync } from "node:fs";

const TOKEN_FILE = "/home/louis/.keys/telegram_indie_radar_bot_token";
const DEFAULT_CHAT = "@IndieRadarPro";
// Overridable so the command can be exercised against a local stub; the default is the real Bot API.
const API = (process.env.TELEGRAM_API_BASE ?? "https://api.telegram.org").replace(/\/+$/, "");

function readToken(): string | null {
  const fromEnv = (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
  if (fromEnv) return fromEnv;
  if (!existsSync(TOKEN_FILE)) return null;
  const fromFile = readFileSync(TOKEN_FILE, "utf8").trim();
  return fromFile || null;
}

function usage(problem: string): never {
  console.error(`purge-telegram-posts: ${problem}`);
  console.error("usage: npx tsx scripts/purge-telegram-posts.ts <message id>... [--chat @IndieRadarPro]");
  process.exit(2);
}

const args = process.argv.slice(2);
let chat = DEFAULT_CHAT;
const ids: number[] = [];
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!;
  if (arg === "--chat") {
    chat = args[i + 1] ?? usage("--chat needs a channel");
    i += 1;
    continue;
  }
  if (!/^\d+$/.test(arg)) usage(`"${arg}" is not a message id`);
  ids.push(Number(arg));
}
if (ids.length === 0) usage("no message ids given");

const token = readToken();
if (!token) usage("no bot token: set TELEGRAM_BOT_TOKEN or provide " + TOKEN_FILE);

let failed = 0;
for (const id of ids) {
  try {
    const res = await fetch(`${API}/bot${token}/deleteMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chat, message_id: id }),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (json?.ok) {
      console.log(`${id}: deleted from ${chat}`);
    } else {
      failed += 1;
      console.log(`${id}: not deleted (${json?.description ?? `HTTP ${res.status}`})`);
    }
  } catch (error) {
    failed += 1;
    console.log(`${id}: not deleted (${error instanceof Error ? error.message : String(error)})`);
  }
}

process.exit(failed > 0 ? 1 : 0);
