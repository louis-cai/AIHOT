import { existsSync, readFileSync } from "node:fs";
import { config } from "../config.ts";
import { sql, type Db } from "../db.ts";
import { listedCondition } from "../publication/scope.ts";

export const DEFAULT_TOKEN_PATH = "/home/louis/.keys/telegram_indie_radar_bot_token";
export const DEFAULT_CHANNEL_ID = "@IndieRadarPro";
export const DEFAULT_BOT_USERNAME = "Indie_RadarBot";
/** The bot's links name the site's configured address, the same one every other exit uses. */
export const DEFAULT_SITE_URL = config.siteUrl;
export const DEFAULT_CHANNEL_URL = "https://t.me/IndieRadarPro";

export interface TelegramUser {
  id: number;
  is_bot: boolean;
  first_name?: string;
  username?: string;
}

export interface TelegramChat {
  id: number | string;
  type: "private" | "group" | "supergroup" | "channel";
  title?: string;
  username?: string;
}

export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
  date?: number;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

export interface BotContext {
  token?: string | null;
  apiBase?: string;
  botUsername?: string;
  channelId?: string;
  siteUrl?: string;
  channelUrl?: string;
  db?: Db;
  fetchFn?: typeof fetch;
}

export interface BotOptions extends BotContext {
  tokenPath?: string;
  pollingTimeoutSeconds?: number;
  retryDelayMs?: number;
}

export interface ArticleResult {
  title: string;
  summary: string | null;
  excerpt: string | null;
  url: string;
  score: number | null;
}

/**
 * Single source of truth for Telegram Bot Token.
 * Reads strictly from /home/louis/.keys/telegram_indie_radar_bot_token or environment.
 */
export function loadBotToken(tokenPath = DEFAULT_TOKEN_PATH): string | null {
  if (process.env.TELEGRAM_BOT_TOKEN) {
    return process.env.TELEGRAM_BOT_TOKEN.trim();
  }
  try {
    if (existsSync(tokenPath)) {
      return readFileSync(tokenPath, "utf8").trim();
    }
  } catch (err: any) {
    console.error(`[loadBotToken] Error reading token from ${tokenPath}:`, err.message);
  }
  return null;
}

export function escapeMarkdown(text: string): string {
  return text.replace(/([_*`\[])/g, "\\$1");
}

/**
 * Command parsing:
 * Identifies /start, /help, /today, /search <term>, or raw text queries.
 * In group chats, requires mention or explicit bot command (e.g. /today@Indie_RadarBot).
 */
export function parseCommand(
  text: string,
  isGroup = false,
  botUsername = DEFAULT_BOT_USERNAME
): { command: string; args: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const mentionPrefix = `@${botUsername.toLowerCase()}`;

  // 1. Check if it starts with bot mention in group (e.g. "@Indie_RadarBot /today" or "@Indie_RadarBot tools")
  if (trimmed.toLowerCase().startsWith(mentionPrefix)) {
    const afterMention = trimmed.slice(mentionPrefix.length).trim();
    if (!afterMention) {
      return { command: "/start", args: "" };
    }
    // Recurse as private style parse
    return parseCommand(afterMention, false, botUsername);
  }

  // 2. Command with slash (e.g. /start, /help, /today, /search, or /today@Indie_RadarBot)
  if (trimmed.startsWith("/")) {
    const parts = trimmed.split(/\s+/);
    const rawCmd = parts[0];
    const args = parts.slice(1).join(" ").trim();

    // Check if command has @botUsername suffix (e.g. /today@Indie_RadarBot)
    const atIndex = rawCmd.indexOf("@");
    if (atIndex !== -1) {
      const baseCmd = rawCmd.slice(0, atIndex).toLowerCase();
      const targetBot = rawCmd.slice(atIndex + 1).toLowerCase();
      if (targetBot !== botUsername.toLowerCase()) {
        // Directed to another bot
        return null;
      }
      return { command: baseCmd, args };
    }

    const baseCmd = rawCmd.toLowerCase();
    if (isGroup) {
      // In group, if command has no @suffix, we still handle standard known commands
      if (["/start", "/help", "/today", "/search"].includes(baseCmd)) {
        return { command: baseCmd, args };
      }
      return null;
    }

    return { command: baseCmd, args };
  }

  // 3. Plain text query
  if (isGroup) {
    // Non-slash text in group without @mention is general conversation, ignore
    return null;
  }

  // In private chat, plain text is treated as a search query
  return { command: "/search", args: trimmed };
}

/**
 * Subscription Gatekeeper:
 * Calls Telegram getChatMember to verify user subscription status in @IndieRadarPro.
 * Allowed statuses: creator, administrator, member, restricted.
 * Left, kicked, or user not found returns false.
 */
export async function checkChannelSubscription(
  userId: number | string,
  options?: {
    token?: string | null;
    apiBase?: string;
    channelId?: string;
    fetchFn?: typeof fetch;
  }
): Promise<boolean> {
  const fetchImpl = options?.fetchFn ?? fetch;
  const channelId = options?.channelId ?? DEFAULT_CHANNEL_ID;
  const token = options?.token ?? loadBotToken();

  const apiBase = options?.apiBase ?? (token ? `https://api.telegram.org/bot${token}` : null);
  if (!apiBase) {
    console.error("[checkChannelSubscription] No Telegram API endpoint or bot token available");
    return false;
  }

  const endpoint = `${apiBase}/getChatMember?chat_id=${encodeURIComponent(channelId)}&user_id=${userId}`;

  try {
    const res = await fetchImpl(endpoint);
    const json = (await res.json()) as {
      ok: boolean;
      result?: { status: string };
      description?: string;
    };

    if (!json.ok || !json.result) {
      console.warn(`[checkChannelSubscription] User ${userId} check failed: ${json.description ?? "unknown error"}`);
      return false;
    }

    const status = json.result.status;
    const allowed = ["creator", "administrator", "member", "restricted"];
    return allowed.includes(status);
  } catch (err: any) {
    console.error(`[checkChannelSubscription] Network error checking user ${userId}:`, err.message);
    return false;
  }
}

/**
 * Returns the gate message and inline keyboard to guide users to subscribe.
 */
export function getGateMessage(originalCommand: string): { text: string; reply_markup: Record<string, unknown> } {
  return {
    text: "🔒 此功能仅对 @IndieRadarPro 频道订阅者开放。\n\n请点击下方按钮关注频道，解锁无限次出海情报查询。",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "👉 关注 @IndieRadarPro", url: DEFAULT_CHANNEL_URL },
          { text: "🔄 我已关注，点此重试", callback_data: `retry:${originalCommand}` },
        ],
      ],
    },
  };
}

/**
 * Overview of Indie Radar with buttons to channel and web site.
 */
export function getStartHelpMessage(siteUrl = DEFAULT_SITE_URL, channelUrl = DEFAULT_CHANNEL_URL): {
  text: string;
  reply_markup: Record<string, unknown>;
} {
  const text =
    "👋 *欢迎使用 Indie Radar 出海情报 Bot！*\n\n" +
    "Indie Radar 每日从全球信源筛选真正高价值的出海工具、开源神器与独立开发变现案例，拒绝垃圾信息。\n\n" +
    "📌 *常用指令：*\n" +
    "• `/today` — 查看今日出海精选情报 (Top 3)\n" +
    "• `/search <关键词>` — 检索精选出海工具与情报\n" +
    "• 直接发送文本 — 自动按关键词检索工具库\n\n" +
    "💡 *提示*：本 Bot 部分功能需订阅官方频道 @IndieRadarPro 解锁。";

  return {
    text,
    reply_markup: {
      inline_keyboard: [
        [
          { text: "👉 关注 @IndieRadarPro", url: channelUrl },
          { text: "🌐 访问官网", url: siteUrl },
        ],
      ],
    },
  };
}

/**
 * Database Query: fetch top N articles from recent public publications.
 * Zero multiple SQL statements, single prepared statement.
 * Strictly enforces publication read-layer scope via listedCondition(now) from packages/backend/src/publication/scope.ts.
 */
export async function fetchTodayArticles(
  db: Db = sql,
  limit = 3,
  now: Date = new Date()
): Promise<ArticleResult[]> {
  const rows = await db<ArticleResult[]>`
    SELECT p.title, p.summary, p.url, p.score, a.excerpt
    FROM publications p
    JOIN articles a ON a.id = p.article_id
    WHERE ${listedCondition(now)}
    ORDER BY coalesce(p.published_at, p.timeline_at, p.discovered_at) DESC
    LIMIT ${limit}
  `;
  return rows.map((r) => ({
    title: r.title,
    summary: r.summary,
    excerpt: r.excerpt,
    url: r.url,
    score: r.score !== null ? Number(r.score) : null,
  }));
}

/**
 * Database Query: case-insensitive search on article titles and excerpts.
 * Zero multiple SQL statements, single prepared statement.
 * Strictly enforces publication read-layer scope via listedCondition(now) from packages/backend/src/publication/scope.ts.
 */
export async function searchArticles(
  keyword: string,
  db: Db = sql,
  limit = 3,
  now: Date = new Date()
): Promise<ArticleResult[]> {
  const pattern = `%${keyword}%`;
  const rows = await db<ArticleResult[]>`
    SELECT p.title, p.summary, p.url, p.score, a.excerpt
    FROM publications p
    JOIN articles a ON a.id = p.article_id
    WHERE ${listedCondition(now)}
      AND (
        p.title ILIKE ${pattern}
        OR coalesce(a.excerpt, '') ILIKE ${pattern}
        OR coalesce(p.summary, '') ILIKE ${pattern}
      )
    ORDER BY coalesce(p.published_at, p.timeline_at, p.discovered_at) DESC
    LIMIT ${limit}
  `;
  return rows.map((r) => ({
    title: r.title,
    summary: r.summary,
    excerpt: r.excerpt,
    url: r.url,
    score: r.score !== null ? Number(r.score) : null,
  }));
}

/**
 * Formats top 3 articles for Telegram response.
 */
export function formatTodayArticles(articles: ArticleResult[]): string {
  if (articles.length === 0) {
    return "📅 *今日出海精选情报*\n\n暂无最新情报发布，请稍后刷新。";
  }

  const parts: string[] = ["📅 *今日出海精选情报 (Top 3)*", ""];

  articles.forEach((item, index) => {
    parts.push(`${index + 1}. *${escapeMarkdown(item.title)}*`);
    const desc = item.summary || item.excerpt || "";
    if (desc) {
      const cleanDesc = desc.length > 120 ? `${desc.slice(0, 117)}...` : desc;
      parts.push(escapeMarkdown(cleanDesc));
    }
    if (item.url) {
      parts.push(`🔗 ${item.url}`);
    }
    parts.push("");
  });

  parts.push("📡 订阅频道：@IndieRadarPro");
  return parts.join("\n").trim();
}

/**
 * Formats search results for Telegram response.
 */
export function formatSearchResults(keyword: string, articles: ArticleResult[]): string {
  if (articles.length === 0) {
    return `🔍 *搜索结果*："${escapeMarkdown(keyword)}"\n\n未找到相关出海工具或情报，请尝试其他关键词。`;
  }

  const parts: string[] = [`🔍 *搜索结果*："${escapeMarkdown(keyword)}" (前 ${articles.length} 条)`, ""];

  articles.forEach((item, index) => {
    parts.push(`${index + 1}. *${escapeMarkdown(item.title)}*`);
    const desc = item.summary || item.excerpt || "";
    if (desc) {
      const cleanDesc = desc.length > 120 ? `${desc.slice(0, 117)}...` : desc;
      parts.push(escapeMarkdown(cleanDesc));
    }
    if (item.url) {
      parts.push(`🔗 ${item.url}`);
    }
    parts.push("");
  });

  parts.push("📡 订阅频道：@IndieRadarPro");
  return parts.join("\n").trim();
}

/**
 * Sends a message via native fetch to Telegram Bot API.
 */
export async function sendTelegramMessage(
  chatId: number | string,
  text: string,
  replyMarkup?: Record<string, unknown>,
  options?: { apiBase?: string; fetchFn?: typeof fetch }
): Promise<{ ok: boolean; messageId?: number; error?: string }> {
  const fetchImpl = options?.fetchFn ?? fetch;
  const token = loadBotToken();
  const apiBase = options?.apiBase ?? (token ? `https://api.telegram.org/bot${token}` : null);

  if (!apiBase) {
    const err = "Missing Telegram API endpoint or bot token";
    console.error(`[sendTelegramMessage] ${err}`);
    return { ok: false, error: err };
  }

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
    parse_mode: "Markdown",
    disable_web_page_preview: true,
  };

  if (replyMarkup) {
    payload.reply_markup = replyMarkup;
  }

  try {
    const res = await fetchImpl(`${apiBase}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const json = (await res.json()) as { ok: boolean; result?: { message_id: number }; description?: string };
    if (json.ok && json.result) {
      return { ok: true, messageId: json.result.message_id };
    }
    console.error(`[sendTelegramMessage] API returned error: ${json.description ?? "unknown error"}`);
    return { ok: false, error: json.description ?? "Unknown error" };
  } catch (err: any) {
    console.error(`[sendTelegramMessage] Fetch failed:`, err.message);
    return { ok: false, error: err.message };
  }
}

/**
 * Answers a callback query via Telegram Bot API.
 */
export async function answerTelegramCallbackQuery(
  callbackQueryId: string,
  text?: string,
  options?: { apiBase?: string; fetchFn?: typeof fetch }
): Promise<boolean> {
  const fetchImpl = options?.fetchFn ?? fetch;
  const token = loadBotToken();
  const apiBase = options?.apiBase ?? (token ? `https://api.telegram.org/bot${token}` : null);

  if (!apiBase) {
    console.error("[answerTelegramCallbackQuery] Missing API base");
    return false;
  }

  try {
    const res = await fetchImpl(`${apiBase}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        text,
      }),
    });
    const json = (await res.json()) as { ok: boolean };
    return Boolean(json.ok);
  } catch (err: any) {
    console.error(`[answerTelegramCallbackQuery] Failed:`, err.message);
    return false;
  }
}

/**
 * Process a single incoming Telegram update (Message or CallbackQuery).
 */
export async function processUpdate(update: TelegramUpdate, ctx: BotContext): Promise<void> {
  const db = ctx.db ?? sql;
  const botUsername = ctx.botUsername ?? DEFAULT_BOT_USERNAME;
  const channelId = ctx.channelId ?? DEFAULT_CHANNEL_ID;
  const siteUrl = ctx.siteUrl ?? DEFAULT_SITE_URL;
  const channelUrl = ctx.channelUrl ?? DEFAULT_CHANNEL_URL;

  // Handle Callback Queries (e.g. retry command after subscribing)
  if (update.callback_query) {
    const cb = update.callback_query;
    const userId = cb.from.id;
    const chatId = cb.message?.chat.id ?? userId;
    const data = cb.data ?? "";

    await answerTelegramCallbackQuery(cb.id, undefined, { apiBase: ctx.apiBase, fetchFn: ctx.fetchFn });

    if (data.startsWith("retry:")) {
      const originalCommand = data.slice("retry:".length);

      const isSubscribed = await checkChannelSubscription(userId, {
        apiBase: ctx.apiBase,
        token: ctx.token,
        channelId,
        fetchFn: ctx.fetchFn,
      });

      if (!isSubscribed) {
        const gate = getGateMessage(originalCommand);
        await sendTelegramMessage(chatId, gate.text, gate.reply_markup, {
          apiBase: ctx.apiBase,
          fetchFn: ctx.fetchFn,
        });
        return;
      }

      // Re-run the command as a new execution
      await executeCommand(originalCommand, userId, chatId, ctx, db, siteUrl, channelUrl);
    }
    return;
  }

  // Handle incoming messages
  if (!update.message || typeof update.message.text !== "string") {
    return;
  }

  const msg = update.message;
  const messageText = msg.text;
  if (!messageText) {
    return;
  }

  const isGroup = msg.chat.type === "group" || msg.chat.type === "supergroup";
  const userId = msg.from?.id;
  const chatId = msg.chat.id;

  if (!userId) {
    console.warn("[processUpdate] Message has no sender user ID, skipping");
    return;
  }

  const parsed = parseCommand(messageText, isGroup, botUsername);
  if (!parsed) {
    return;
  }

  const { command, args } = parsed;
  const fullCommandString = args ? `${command} ${args}` : command;

  // /start or /help: free overview with navigation buttons
  if (command === "/start" || command === "/help") {
    const helpMsg = getStartHelpMessage(siteUrl, channelUrl);
    await sendTelegramMessage(chatId, helpMsg.text, helpMsg.reply_markup, {
      apiBase: ctx.apiBase,
      fetchFn: ctx.fetchFn,
    });
    return;
  }

  // Subscription gate check for query commands (/today, /search)
  const isSubscribed = await checkChannelSubscription(userId, {
    apiBase: ctx.apiBase,
    token: ctx.token,
    channelId,
    fetchFn: ctx.fetchFn,
  });

  if (!isSubscribed) {
    const gate = getGateMessage(fullCommandString);
    await sendTelegramMessage(chatId, gate.text, gate.reply_markup, {
      apiBase: ctx.apiBase,
      fetchFn: ctx.fetchFn,
    });
    return;
  }

  // User is subscribed, execute the query command
  await executeCommand(fullCommandString, userId, chatId, ctx, db, siteUrl, channelUrl);
}

/**
 * Executes a verified command for a subscribed user.
 */
async function executeCommand(
  cmdString: string,
  userId: number,
  chatId: number | string,
  ctx: BotContext,
  db: Db,
  siteUrl: string,
  channelUrl: string
): Promise<void> {
  const parts = cmdString.trim().split(/\s+/);
  const cmd = parts[0]?.toLowerCase();
  const args = parts.slice(1).join(" ").trim();

  if (cmd === "/today") {
    try {
      const articles = await fetchTodayArticles(db, 3);
      const text = formatTodayArticles(articles);
      await sendTelegramMessage(chatId, text, undefined, {
        apiBase: ctx.apiBase,
        fetchFn: ctx.fetchFn,
      });
    } catch (err: any) {
      console.error("[executeCommand] Error fetching today articles:", err.message);
      await sendTelegramMessage(chatId, "⚠️ 查询今日情报失败，请稍后重试。", undefined, {
        apiBase: ctx.apiBase,
        fetchFn: ctx.fetchFn,
      });
    }
    return;
  }

  if (cmd === "/search") {
    if (!args) {
      await sendTelegramMessage(
        chatId,
        "💡 请输入要搜索的关键词，例如：`/search Next.js` 或 `/search 出海`",
        undefined,
        {
          apiBase: ctx.apiBase,
          fetchFn: ctx.fetchFn,
        }
      );
      return;
    }

    try {
      const results = await searchArticles(args, db, 3);
      const text = formatSearchResults(args, results);
      await sendTelegramMessage(chatId, text, undefined, {
        apiBase: ctx.apiBase,
        fetchFn: ctx.fetchFn,
      });
    } catch (err: any) {
      console.error(`[executeCommand] Error searching articles for '${args}':`, err.message);
      await sendTelegramMessage(chatId, "⚠️ 搜索出海情报失败，请稍后重试。", undefined, {
        apiBase: ctx.apiBase,
        fetchFn: ctx.fetchFn,
      });
    }
    return;
  }

  if (cmd === "/start" || cmd === "/help") {
    const helpMsg = getStartHelpMessage(siteUrl, channelUrl);
    await sendTelegramMessage(chatId, helpMsg.text, helpMsg.reply_markup, {
      apiBase: ctx.apiBase,
      fetchFn: ctx.fetchFn,
    });
    return;
  }

  // Unknown command fallback
  await sendTelegramMessage(
    chatId,
    "❓ 未知指令。可用指令：\n• `/today` — 今日精选情报\n• `/search <关键词>` — 搜索出海工具与情报",
    undefined,
    {
      apiBase: ctx.apiBase,
      fetchFn: ctx.fetchFn,
    }
  );
}

/**
 * Long-polling engine:
 * Repeatedly calls getUpdates with offset tracking and graceful error handling.
 */
export async function startBot(options: BotOptions = {}): Promise<{ stop: () => void }> {
  const token = options.token ?? loadBotToken(options.tokenPath);
  if (!token && !options.apiBase) {
    throw new Error(
      "Missing Telegram Bot Token in ~/.keys/telegram_indie_radar_bot_token and no apiBase provided"
    );
  }

  const apiBase = options.apiBase ?? `https://api.telegram.org/bot${token}`;
  const timeoutSeconds = options.pollingTimeoutSeconds ?? 25;
  const retryDelay = options.retryDelayMs ?? 3000;
  const fetchImpl = options.fetchFn ?? fetch;

  const ctx: BotContext = {
    token,
    apiBase,
    botUsername: options.botUsername ?? DEFAULT_BOT_USERNAME,
    channelId: options.channelId ?? DEFAULT_CHANNEL_ID,
    siteUrl: options.siteUrl ?? DEFAULT_SITE_URL,
    channelUrl: options.channelUrl ?? DEFAULT_CHANNEL_URL,
    db: options.db ?? sql,
    fetchFn: fetchImpl,
  };

  let isRunning = true;
  let offset = 0;

  console.log(`[IndieRadar Bot] Bot engine active. Listening for updates...`);

  const pollLoop = async () => {
    while (isRunning) {
      try {
        const url = `${apiBase}/getUpdates?offset=${offset}&timeout=${timeoutSeconds}`;
        const res = await fetchImpl(url);

        if (!res.ok) {
          console.error(`[Bot Poll] HTTP ${res.status} from getUpdates`);
          await new Promise((r) => setTimeout(r, retryDelay));
          continue;
        }

        const data = (await res.json()) as {
          ok: boolean;
          result?: TelegramUpdate[];
          description?: string;
        };

        if (!data.ok || !Array.isArray(data.result)) {
          console.error(`[Bot Poll] API returned not ok: ${data.description ?? "unknown error"}`);
          await new Promise((r) => setTimeout(r, retryDelay));
          continue;
        }

        for (const update of data.result) {
          if (!isRunning) break;
          offset = update.update_id + 1;
          try {
            await processUpdate(update, ctx);
          } catch (updateErr: any) {
            console.error(`[Bot Poll] Error processing update ${update.update_id}:`, updateErr.message);
          }
        }
      } catch (pollErr: any) {
        if (!isRunning) break;
        console.error("[Bot Poll] Polling error:", pollErr.message);
        await new Promise((r) => setTimeout(r, retryDelay));
      }
    }
  };

  // Launch polling in background
  pollLoop().catch((loopErr) => {
    console.error("[Bot Poll] Uncaught fatal error in polling loop:", loopErr);
  });

  return {
    stop: () => {
      isRunning = false;
      console.log("[IndieRadar Bot] Polling loop stopped.");
    },
  };
}

// Auto-start when executed as script (Node.js / tsx CLI or PM2)
const isDirectExecution =
  process.argv[1] &&
  (process.argv[1].endsWith("query-bot.ts") || process.argv[1].endsWith("query-bot.js"));

if (isDirectExecution) {
  console.log("[IndieRadar Bot] Initializing Telegram Interactive Query Bot process...");
  startBot().catch((err) => {
    console.error("[IndieRadar Bot] Failed to initialize bot:", err);
    process.exit(1);
  });
}
