// Dual-Account X (Twitter) Distribution Pipeline for Indie Radar.
// Supports Target A (Personal: @louis__cai) and Target B (Brand: @IndieRadarPro).
import crypto from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { sql } from "../db.ts";
import { itemUrl } from "../publication/links.ts";
import { detectXAuthor, type XAuthorMetadata, type XAuthorResult } from "./x-author.ts";
import { GATE_OFF_REASON, liveSendAllowed, suppressed } from "./live-gate.ts";

export const X_CREDENTIALS_PATHS = {
  personal: "/home/louis/.keys/x_personal_token.json",
  brand: "/home/louis/.keys/x_brand_token.json",
};

// Buffer (official, platform-certified X enterprise partner) integration.
// Twitter API v2 direct posting returns HTTP 402 (credits depleted) since X
// discontinued the free posting tier; Buffer's free plan publishes to up to
// 3 connected channels with zero X API credits and zero ban risk.
export const BUFFER_TOKEN_PATH = "/home/louis/.keys/buffer_api_token";
export const BUFFER_API_URL = "https://api.buffer.com";
export const BUFFER_CHANNELS = {
  personal: "6ad20d65778b240e2f28334d", // @louis__cai
  brand: "6879c1d3459a7d1cfbdb29ed", // @IndieRadarPro
};

export interface XCredentials {
  bearer_token?: string;
  api_key?: string;
  api_secret?: string;
  access_token?: string;
  access_token_secret?: string;
}

export interface SendXPostOptions extends XAuthorMetadata {
  articleId: string;
  title: string;
  summary?: string | null;
  reason?: string | null;
  oneLine?: string;
  insight?: string;
  author?: string | null;
  sourceName?: string | null;
  language?: string | null;
  url?: string | null;
  bodyText?: string | null;
  personalCredentialsPath?: string;
  brandCredentialsPath?: string;
  apiEndpoint?: string;
  bufferTokenPath?: string;
  bufferApiEndpoint?: string;
  db?: any;
}

export interface XPostResult {
  ok: boolean;
  targetKey: "x-personal-content" | "x-brand-content";
  tweetText: string;
  tweetId?: string;
  skipped?: boolean;
  reason?: string;
  error?: string;
  status?: number;
  suppressed?: boolean;
}

/**
 * Extracts a concise one-line product description from summary or title.
 */
export function extractOneLine(text?: string | null): string {
  if (!text) return "";
  const whatMatch = text.match(/【这是什么】\s*([^\n【]+)/);
  if (whatMatch && whatMatch[1]) {
    return whatMatch[1].trim();
  }
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length > 0) {
    return lines[0].replace(/^【[^】]+】\s*/, "").trim();
  }
  return text.trim();
}

/**
 * Cleans the insight / reason text by stripping common prefixes.
 */
export function cleanInsight(text?: string | null): string {
  if (!text) return "";
  return text
    .replace(/^(?:\*{1,2}|💡\s*)?(?:速评|亮点|Key takeaway)[:：]\s*(?:\*{1,2})?/i, "")
    .trim();
}

/**
 * Formats a Target A personal peer-review tweet (Personal account @louis__cai).
 * Enforces the 280-character tweet limit with progressive truncation.
 */
export function formatPersonalTweet(opts: {
  title: string;
  oneLine: string;
  insight: string;
  xHandle: string;
}): string {
  const handle = opts.xHandle.replace(/^@/, "").trim();
  const baseHeader = "刷到一个国人开发者的项目，做得挺扎实：\n\n";
  const authorAndFooter = `\n作者 @${handle}\n\n完整测评收录在 @IndieRadarPro`;

  let title = opts.title.trim();
  let oneLine = opts.oneLine.trim();
  let insight = opts.insight.trim();

  const render = (t: string, o: string, ins: string) =>
    `${baseHeader}${t} — ${o}\n\n亮点：${ins}${authorAndFooter}`;

  let tweet = render(title, oneLine, insight);
  if (tweet.length <= 280) return tweet;

  // Step 1: Truncate insight
  let excess = tweet.length - 280;
  if (insight.length > 20) {
    const keep = Math.max(15, insight.length - excess - 3);
    insight = insight.slice(0, keep) + "...";
    tweet = render(title, oneLine, insight);
    if (tweet.length <= 280) return tweet;
  }

  // Step 2: Truncate oneLine
  excess = tweet.length - 280;
  if (oneLine.length > 20) {
    const keep = Math.max(15, oneLine.length - excess - 3);
    oneLine = oneLine.slice(0, keep) + "...";
    tweet = render(title, oneLine, insight);
    if (tweet.length <= 280) return tweet;
  }

  // Step 3: Truncate title
  excess = tweet.length - 280;
  if (title.length > 15) {
    const keep = Math.max(10, title.length - excess - 3);
    title = title.slice(0, keep) + "...";
    tweet = render(title, oneLine, insight);
  }

  if (tweet.length > 280) {
    tweet = tweet.slice(0, 277) + "...";
  }

  return tweet;
}

/**
 * Formats a Target B brand radar tweet (Brand account @IndieRadarPro).
 * Enforces the 280-character tweet limit with progressive truncation.
 */
export function formatBrandTweet(opts: {
  title: string;
  oneLine: string;
  insight: string;
  xHandle?: string | null;
  articleId: string;
}): string {
  const handle = opts.xHandle ? opts.xHandle.replace(/^@/, "").trim() : null;
  const builtBy = handle ? `\nBuilt by @${handle}` : "";
  const footer = `\n\n🔗 Read more: ${itemUrl(opts.articleId)}`;

  let title = opts.title.trim();
  let oneLine = opts.oneLine.trim();
  let insight = opts.insight.trim();

  const render = (t: string, o: string, ins: string) =>
    `🚨 [Indie Radar] ${t}\n\n${o}\n\nKey takeaway: ${ins}${builtBy}${footer}`;

  let tweet = render(title, oneLine, insight);
  if (tweet.length <= 280) return tweet;

  // Step 1: Truncate insight
  let excess = tweet.length - 280;
  if (insight.length > 20) {
    const keep = Math.max(15, insight.length - excess - 3);
    insight = insight.slice(0, keep) + "...";
    tweet = render(title, oneLine, insight);
    if (tweet.length <= 280) return tweet;
  }

  // Step 2: Truncate oneLine
  excess = tweet.length - 280;
  if (oneLine.length > 20) {
    const keep = Math.max(15, oneLine.length - excess - 3);
    oneLine = oneLine.slice(0, keep) + "...";
    tweet = render(title, oneLine, insight);
    if (tweet.length <= 280) return tweet;
  }

  // Step 3: Truncate title
  excess = tweet.length - 280;
  if (title.length > 15) {
    const keep = Math.max(10, title.length - excess - 3);
    title = title.slice(0, keep) + "...";
    tweet = render(title, oneLine, insight);
  }

  if (tweet.length > 280) {
    tweet = tweet.slice(0, 277) + "...";
  }

  return tweet;
}

/**
 * Loads Buffer API bearer token from a text file.
 * Returns null gracefully if absent or empty.
 */
export function loadBufferToken(path: string = BUFFER_TOKEN_PATH): string | null {
  try {
    if (!existsSync(path)) {
      return null;
    }
    const raw = readFileSync(path, "utf8").trim();
    return raw || null;
  } catch {
    return null;
  }
}

export const BUFFER_CREATE_POST_MUTATION = `mutation CreatePost($input: CreatePostInput!) {
  createPost(input: $input) {
    __typename
    ... on PostActionSuccess {
      post {
        id
        status
        text
      }
    }
    ... on LimitReachedError { message }
    ... on InvalidInputError { message }
    ... on RestProxyError { message }
    ... on UnauthorizedError { message }
    ... on UnexpectedError { message }
  }
}`;

/**
 * Posts tweet text via Buffer GraphQL API.
 * Uses official enterprise partner integration to publish immediately (shareNow)
 * without consuming pay-per-use X/Twitter API credits.
 */
export async function postTweetViaBuffer(opts: {
  channelId: string;
  text: string;
  token: string;
  apiEndpoint?: string;
}): Promise<{ ok: boolean; tweetId?: string; error?: string; status?: number; suppressed?: boolean; reason?: string }> {
  // Every X post function asks the gate first: a test run, an ad-hoc script or a mis-started worker must
  // not publish on either account.
  if (!liveSendAllowed()) return suppressed("x", GATE_OFF_REASON);

  try {
    const endpoint = opts.apiEndpoint ?? BUFFER_API_URL;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${opts.token}`,
        "Content-Type": "application/json",
        "User-Agent": "IndieRadar/1.0",
      },
      body: JSON.stringify({
        query: BUFFER_CREATE_POST_MUTATION,
        variables: {
          input: {
            channelId: opts.channelId,
            text: opts.text,
            mode: "shareNow",
            schedulingType: "automatic",
            needsApproval: false,
            assets: [],
          },
        },
      }),
    });

    if (res.status !== 200) {
      const errorText = await res.text();
      return { ok: false, status: res.status, error: errorText };
    }

    const data = (await res.json()) as any;
    if (data.errors && Array.isArray(data.errors) && data.errors.length > 0) {
      const errorMsg = data.errors.map((e: any) => e.message || JSON.stringify(e)).join("; ");
      return { ok: false, status: res.status, error: errorMsg };
    }

    const createPost = data?.data?.createPost;
    if (!createPost) {
      return { ok: false, status: res.status, error: "Empty createPost response" };
    }

    if (createPost.__typename === "PostActionSuccess" && createPost.post) {
      return { ok: true, tweetId: createPost.post.id, status: res.status };
    }

    const errorMessage = createPost.message || `Buffer error: ${createPost.__typename}`;
    return { ok: false, status: res.status, error: errorMessage };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * Loads and validates X API credentials from a JSON file.
 * Returns null gracefully if absent or incomplete, with a single log line.
 */
export function loadXCredentials(path: string): XCredentials | null {
  try {
    if (!existsSync(path)) {
      console.log(`[X Post] Credentials not found at ${path}, skipping actual post.`);
      return null;
    }
    const raw = readFileSync(path, "utf8").trim();
    if (!raw) {
      console.log(`[X Post] Credentials not found at ${path}, skipping actual post.`);
      return null;
    }
    const json = JSON.parse(raw);
    if (json.bearer_token && typeof json.bearer_token === "string" && json.bearer_token.trim()) {
      return { bearer_token: json.bearer_token.trim() };
    }
    if (
      json.api_key &&
      json.api_secret &&
      json.access_token &&
      json.access_token_secret
    ) {
      return {
        api_key: String(json.api_key).trim(),
        api_secret: String(json.api_secret).trim(),
        access_token: String(json.access_token).trim(),
        access_token_secret: String(json.access_token_secret).trim(),
      };
    }
    console.log(`[X Post] Credentials not found at ${path}, skipping actual post.`);
    return null;
  } catch (err) {
    console.log(`[X Post] Credentials not found at ${path}, skipping actual post.`);
    return null;
  }
}

/**
 * Percent encode conforming to RFC 5849.
 */
function percentEncode(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Builds RFC 5849 OAuth 1.0a Authorization header.
 */
export function buildOAuth1Header(opts: {
  method: string;
  url: string;
  apiKey: string;
  apiSecret: string;
  accessToken: string;
  accessTokenSecret: string;
}): string {
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: opts.apiKey,
    oauth_nonce: crypto.randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: opts.accessToken,
    oauth_version: "1.0",
  };

  const paramString = Object.keys(oauthParams)
    .sort()
    .map((k) => `${percentEncode(k)}=${percentEncode(oauthParams[k])}`)
    .join("&");

  // Clean base URL without query parameters
  const baseUrl = opts.url.split("?")[0];
  const baseString = `${opts.method.toUpperCase()}&${percentEncode(baseUrl)}&${percentEncode(paramString)}`;
  const signingKey = `${percentEncode(opts.apiSecret)}&${percentEncode(opts.accessTokenSecret)}`;
  const signature = crypto.createHmac("sha1", signingKey).update(baseString).digest("base64");

  oauthParams.oauth_signature = signature;

  const headerParts = Object.keys(oauthParams)
    .sort()
    .map((k) => `${percentEncode(k)}="${percentEncode(oauthParams[k])}"`);

  return `OAuth ${headerParts.join(", ")}`;
}

/**
 * Posts tweet text to Twitter API v2.
 */
export async function postTweetToTwitter(
  text: string,
  credentials: XCredentials,
  apiEndpoint = "https://api.twitter.com/2/tweets"
): Promise<{ ok: boolean; tweetId?: string; error?: string; status?: number; suppressed?: boolean; reason?: string }> {
  if (!liveSendAllowed()) return suppressed("x", GATE_OFF_REASON);

  try {
    let authHeader: string;
    if (credentials.bearer_token) {
      authHeader = `Bearer ${credentials.bearer_token}`;
    } else if (
      credentials.api_key &&
      credentials.api_secret &&
      credentials.access_token &&
      credentials.access_token_secret
    ) {
      authHeader = buildOAuth1Header({
        method: "POST",
        url: apiEndpoint,
        apiKey: credentials.api_key,
        apiSecret: credentials.api_secret,
        accessToken: credentials.access_token,
        accessTokenSecret: credentials.access_token_secret,
      });
    } else {
      return { ok: false, error: "invalid_credentials" };
    }

    const res = await fetch(apiEndpoint, {
      method: "POST",
      headers: {
        "Authorization": authHeader,
        "Content-Type": "application/json",
        "User-Agent": "IndieRadar/1.0",
      },
      body: JSON.stringify({ text }),
    });

    if (res.status === 200 || res.status === 201) {
      const data = (await res.json()) as { data?: { id?: string } };
      return { ok: true, tweetId: data?.data?.id, status: res.status };
    }

    const errorText = await res.text();
    return { ok: false, status: res.status, error: errorText };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

/**
 * Registers dual-account X notify targets in notify_targets table.
 */
export async function ensureXNotifyTargets(db: any = sql): Promise<void> {
  await db`
    INSERT INTO notify_targets (key, purpose, kind, enabled, note)
    VALUES ('x-personal-content', 'content', 'log', true, 'X Personal @louis__cai')
    ON CONFLICT (key) DO UPDATE SET enabled = true
  `;
  await db`
    INSERT INTO notify_targets (key, purpose, kind, enabled, note)
    VALUES ('x-brand-content', 'content', 'log', true, 'X Brand @IndieRadarPro')
    ON CONFLICT (key) DO UPDATE SET enabled = true
  `;
}

/**
 * Records an X delivery outcome in the deliveries table.
 */
export async function recordXDelivery(
  params: {
    targetKey: string;
    articleId: string;
    dedupeKey: string;
    status: "sent" | "skipped" | "failed";
    sentAt?: Date | null;
  },
  db: any = sql
): Promise<void> {
  await db`
    INSERT INTO notify_targets (key, purpose, kind, enabled, note)
    VALUES (${params.targetKey}, 'content', 'log', true, ${params.targetKey === "x-personal-content" ? "X Personal @louis__cai" : "X Brand @IndieRadarPro"})
    ON CONFLICT (key) DO UPDATE SET enabled = true
  `;
  if (params.status === "sent") {
    await db`
      INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status, sent_at)
      VALUES (${params.targetKey}, 'selected', ${params.articleId}, ${params.dedupeKey}, 'sent', ${params.sentAt ?? new Date()})
      ON CONFLICT (target_key, dedupe_key) DO NOTHING
    `;
  } else {
    await db`
      INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status)
      VALUES (${params.targetKey}, 'selected', ${params.articleId}, ${params.dedupeKey}, ${params.status})
      ON CONFLICT (target_key, dedupe_key) DO NOTHING
    `;
  }
}

/**
 * Checks whether an article was already successfully sent by any X channel (personal or brand).
 * Enforces strict mutual exclusion between personal and brand accounts.
 */
export async function isXArticleAlreadySent(articleId: string, db: any = sql): Promise<boolean> {
  const [alreadySentX] = await db`
    SELECT 1 FROM deliveries
    WHERE subject_id = ${articleId}
      AND target_key IN ('x-personal-content', 'x-brand-content')
      AND status = 'sent'
  `;
  if (alreadySentX) {
    console.log(`[X Post] Article ${articleId} was already sent by an X channel. Skipping to enforce strict mutual exclusion.`);
    return true;
  }
  return false;
}

/**
 * Dispatches an X post to either Target A (Personal) or Target B (Brand).
 */
export async function sendXPost(opts: SendXPostOptions): Promise<XPostResult> {
  const authorInfo: XAuthorResult = detectXAuthor({
    author: opts.author,
    url: opts.url,
    title: opts.title,
    summary: opts.summary,
    bodyText: opts.bodyText,
    source_name: opts.sourceName,
    language: opts.language,
  });

  const isPersonal = authorInfo.isChinese && Boolean(authorInfo.xHandle) && authorInfo.confidence === "high";
  const targetKey: "x-personal-content" | "x-brand-content" = isPersonal ? "x-personal-content" : "x-brand-content";

  // Check strict mutual exclusion if db connection is provided
  if (opts.db) {
    const alreadySent = await isXArticleAlreadySent(opts.articleId, opts.db);
    if (alreadySent) {
      return {
        ok: false,
        skipped: true,
        reason: "already_sent_x_mutual_exclusion",
        targetKey,
        tweetText: "",
      };
    }
  }

  const oneLine = opts.oneLine || extractOneLine(opts.summary || opts.title);
  const insight = opts.insight || cleanInsight(opts.reason || opts.summary || "");

  const tweetText = isPersonal
    ? formatPersonalTweet({
        title: opts.title,
        oneLine,
        insight,
        xHandle: authorInfo.xHandle!,
      })
    : formatBrandTweet({
        title: opts.title,
        oneLine,
        insight,
        xHandle: authorInfo.xHandle,
        articleId: opts.articleId,
      });

  // Prioritize official Buffer API partner integration when buffer token exists
  const bufferTokenPath = opts.bufferTokenPath ?? BUFFER_TOKEN_PATH;
  const bufferToken = loadBufferToken(bufferTokenPath);

  if (bufferToken) {
    const channelId = targetKey === "x-personal-content"
      ? BUFFER_CHANNELS.personal
      : BUFFER_CHANNELS.brand;

    const bufferRes = await postTweetViaBuffer({
      channelId,
      text: tweetText,
      token: bufferToken,
      apiEndpoint: opts.bufferApiEndpoint,
    });

    if (bufferRes.ok) {
      return {
        ok: true,
        tweetId: bufferRes.tweetId,
        targetKey,
        tweetText,
        status: bufferRes.status,
        ...(bufferRes.suppressed ? { suppressed: true, reason: bufferRes.reason } : {}),
      };
    }

    return {
      ok: false,
      error: bufferRes.error,
      status: bufferRes.status,
      targetKey,
      tweetText,
    };
  }

  // Fallback to X API when Buffer token is absent
  const credsPath = isPersonal
    ? (opts.personalCredentialsPath ?? X_CREDENTIALS_PATHS.personal)
    : (opts.brandCredentialsPath ?? X_CREDENTIALS_PATHS.brand);

  const creds = loadXCredentials(credsPath);
  if (!creds) {
    return {
      ok: false,
      skipped: true,
      reason: "credentials_missing",
      targetKey,
      tweetText,
    };
  }

  const postResult = await postTweetToTwitter(tweetText, creds, opts.apiEndpoint);
  return {
    ...postResult,
    targetKey,
    tweetText,
  };
}
