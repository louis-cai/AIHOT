// Author and language detection for X (Twitter) distribution pipeline.
// Analyzes article metadata, source, author, and content text.

export interface XAuthorMetadata {
  source?: string | null;
  source_name?: string | null;
  sourceName?: string | null;
  language?: string | null;
  title?: string | null;
  summary?: string | null;
  author?: string | null;
  url?: string | null;
  bodyText?: string | null;
  body_text?: string | null;
  [key: string]: unknown;
}

export interface XAuthorResult {
  isChinese: boolean;
  xHandle: string | null;
  confidence: "high" | "low" | null;
}

/** Platform system keywords and paths that cannot be user handles (case-insensitive) */
export const X_PLATFORM_KEYWORDS = new Set([
  "home",
  "share",
  "intent",
  "search",
  "explore",
  "notifications",
  "messages",
  "settings",
  "indieradarpro",
  "i",
  "hashtag",
  "tos",
  "privacy",
  "status",
  "jobs",
  "help",
  "about",
  "blog",
  "developer",
  "api",
  "support",
]);

/**
 * Validates whether candidate string is a valid Twitter username:
 * 1 to 15 alphanumeric characters or underscores, not matching platform keywords.
 */
export function isValidXHandle(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const clean = candidate.replace(/^@/, "").trim();
  if (!/^[a-zA-Z0-9_]{1,15}$/.test(clean)) return false;
  if (X_PLATFORM_KEYWORDS.has(clean.toLowerCase())) return false;
  return true;
}

/**
 * Normalizes an X handle by stripping leading '@' and trimming.
 */
export function normalizeXHandle(handle: string): string {
  return handle.replace(/^@/, "").trim();
}

/**
 * Checks if the content is Chinese:
 * - Source is V2EX or NodeSeek (case-insensitive)
 * - Language tag starts with 'zh'
 * - Chinese character ratio in title/summary > 0.15
 */
export function isChineseContent(meta: XAuthorMetadata): boolean {
  const source = (meta.source || meta.source_name || meta.sourceName || "").trim().toLowerCase();
  if (source.includes("v2ex") || source.includes("nodeseek")) {
    return true;
  }

  if (meta.language && meta.language.trim().toLowerCase().startsWith("zh")) {
    return true;
  }

  const text = `${meta.title ?? ""} ${meta.summary ?? ""}`.trim();
  if (text.length > 0) {
    const chineseChars = text.match(/[\u4e00-\u9fa5]/g) || [];
    const ratio = chineseChars.length / text.length;
    if (ratio > 0.15) {
      return true;
    }
  }

  return false;
}

/**
 * Regular expressions for Twitter / X profile URLs and mentions.
 */
export const X_PROFILE_URL_REGEX =
  /(?:^|[^a-zA-Z0-9_.-])(?:https?:\/\/)?(?:www\.)?(?:twitter\.com|x\.com)\/([a-zA-Z0-9_]{1,15})(?=[^a-zA-Z0-9_]|$)/gi;
const X_MENTION_REGEX = /(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]{1,15})\b/g;

/**
 * Extracts X/Twitter username and confidence:
 * - 'high': extracted from explicit x.com/twitter.com profile link or author field
 * - 'low': extracted from body text mention
 * - null: none found
 */
export function extractXHandle(meta: XAuthorMetadata): {
  xHandle: string | null;
  confidence: "high" | "low" | null;
} {
  // 1. Check author field (explicit author field -> high confidence)
  if (meta.author && typeof meta.author === "string") {
    const authorStr = meta.author.trim();

    // Check if author contains a profile URL (e.g. https://x.com/user or https://twitter.com/user)
    const urlMatches = Array.from(authorStr.matchAll(X_PROFILE_URL_REGEX));
    for (const match of urlMatches) {
      const candidate = match[1];
      if (isValidXHandle(candidate)) {
        return { xHandle: normalizeXHandle(candidate), confidence: "high" };
      }
    }

    // Check if author contains @handle or starts with @
    const mentionMatches = Array.from(authorStr.matchAll(X_MENTION_REGEX));
    for (const match of mentionMatches) {
      const candidate = match[1];
      if (isValidXHandle(candidate)) {
        return { xHandle: normalizeXHandle(candidate), confidence: "high" };
      }
    }

    if (authorStr.startsWith("@") && isValidXHandle(authorStr)) {
      return { xHandle: normalizeXHandle(authorStr), confidence: "high" };
    }
  }

  // 2. Check article URL if it points directly to an x.com or twitter.com post / profile
  if (meta.url && typeof meta.url === "string") {
    const urlMatches = Array.from(meta.url.matchAll(X_PROFILE_URL_REGEX));
    for (const match of urlMatches) {
      const candidate = match[1];
      if (isValidXHandle(candidate)) {
        return { xHandle: normalizeXHandle(candidate), confidence: "high" };
      }
    }
  }

  // 3. Check explicit x.com / twitter.com profile links in body text, summary, or title
  const bodyCombined = `${meta.bodyText ?? ""} ${meta.body_text ?? ""} ${meta.summary ?? ""} ${meta.title ?? ""}`;
  if (bodyCombined.trim()) {
    const urlMatches = Array.from(bodyCombined.matchAll(X_PROFILE_URL_REGEX));
    for (const match of urlMatches) {
      const candidate = match[1];
      if (isValidXHandle(candidate)) {
        return { xHandle: normalizeXHandle(candidate), confidence: "high" };
      }
    }

    // 4. Check @handle mentions in body text / summary (low confidence)
    const mentionMatches = Array.from(bodyCombined.matchAll(X_MENTION_REGEX));
    for (const match of mentionMatches) {
      const candidate = match[1];
      if (isValidXHandle(candidate)) {
        return { xHandle: normalizeXHandle(candidate), confidence: "low" };
      }
    }
  }

  return { xHandle: null, confidence: null };
}

/**
 * Analyzes article metadata, source, author, and text to determine:
 * - isChinese
 * - xHandle
 * - confidence
 */
export function detectXAuthor(meta: XAuthorMetadata): XAuthorResult {
  const isChinese = isChineseContent(meta);
  const { xHandle, confidence } = extractXHandle(meta);

  return {
    isChinese,
    xHandle,
    confidence,
  };
}
