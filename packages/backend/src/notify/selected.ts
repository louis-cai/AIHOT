// Selected-item pushes to the content groups. One card per new fact: a short same-title lease holds
// back concurrent duplicates until grouping settles the fact, and the fact (or the article when it
// has none) is the dedupe identity per target. Old, backfilled or silenced items are never pushed.
import { sql } from "../db.ts";
import { itemUrl as itemLink } from "../publication/links.ts";
import { sha256 } from "../lib/ids.ts";
import { deliverContent } from "./deliver.ts";
import { selectedContent } from "./selected-content.ts";
import { sendTelegramPost } from "./telegram.ts";
import { sendDiscordPost } from "./discord.ts";
import { sendXPost, ensureXNotifyTargets } from "./x.ts";
import { detectXAuthor } from "./x-author.ts";

const LEASE_MS = 10 * 60_000;

export type PushOutcome =
  | { status: "pushed" | "skipped"; reason?: string; targets?: Array<{ target: string; status: string }> }
  | { status: "retry"; after: Date; reason: string };

function normalizedTitle(t: string) {
  return t.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** Night silence in Asia/Shanghai (UTC+8): 23:00 to 08:30 */
export function getNightSilenceDelay(now: Date): Date | null {
  const beijingTime = new Date(now.getTime() + 8 * 3600_000);
  const hour = beijingTime.getUTCHours();
  const minute = beijingTime.getUTCMinutes();
  if (hour >= 23 || hour < 8 || (hour === 8 && minute < 30)) {
    const targetBeijing = new Date(beijingTime);
    if (hour >= 23) targetBeijing.setUTCDate(targetBeijing.getUTCDate() + 1);
    targetBeijing.setUTCHours(8, 30, 0, 0);
    return new Date(targetBeijing.getTime() - 8 * 3600_000);
  }
  return null;
}

export async function pushSelected(articleId: string, now = new Date()): Promise<PushOutcome> {
  const content = await selectedContent(articleId, now);
  if (content.status !== "ready") return content;
  const r = content.article;

  // Same-title lease: a concurrent report with the same headline waits for grouping.
  const leaseKey = `selected-title:${sha256(normalizedTitle(r.title)).slice(0, 24)}`;
  const [lease] = await sql<{ holder: string }[]>`
    INSERT INTO delivery_leases (lease_key, holder, expires_at) VALUES (${leaseKey}, ${articleId}, ${new Date(now.getTime() + LEASE_MS)})
    ON CONFLICT (lease_key) DO UPDATE SET holder = CASE WHEN delivery_leases.expires_at < ${now} THEN EXCLUDED.holder ELSE delivery_leases.holder END,
      expires_at = CASE WHEN delivery_leases.expires_at < ${now} THEN EXCLUDED.expires_at ELSE delivery_leases.expires_at END
    RETURNING holder`;
  if (lease && lease.holder !== articleId && !r.fact_id) return { status: "retry", after: new Date(now.getTime() + 2 * 60_000), reason: "same title in flight" };

  const dedupeKey = r.fact_id ? `selected:fact:${r.fact_id}` : `selected:article:${articleId}`;
  // Reports grouped into this fact after one of them was sent under an earlier fact still count as sent:
  // a sent or uncertain sibling among the current members stops the push.
  const siblings = r.fact_id
    ? (await sql<{ article_id: string }[]>`SELECT article_id FROM fact_articles WHERE fact_id = ${r.fact_id} AND article_id <> ${articleId}`).map((x) => x.article_id)
    : [];
  const targets = await deliverContent({ subjectKind: "selected", subjectId: articleId, dedupeKey, contentAt: r.discovered_at, card: content.card, siblings });

  // Telegram push to @IndieRadarPro (Industry Benchmark Guards)
  // 1. Min score: >= 68 for Telegram (highest signal only, website keeps >= 60)
  // 2. Night silence: 23:00 - 08:30 (Asia/Shanghai)
  // 3. Cooldown: at least 150 minutes (2.5 hours) between Telegram messages
  // 4. Daily cap: at most 4 messages per 24 hours
  const TG_CHAT = "@IndieRadarPro";
  const TG_MIN_SCORE = 68;
  const TG_COOLDOWN_MS = 150 * 60_000;
  const TG_DAILY_MAX = 4;
  const tgDedupe = `tg:${dedupeKey}`;

  try {
    const [existingTg] = await sql`SELECT 1 FROM deliveries WHERE dedupe_key = ${tgDedupe}`;
    if (!existingTg) {
      // 1. Check score gate
      if (r.score !== null && Number(r.score) < TG_MIN_SCORE) {
        console.log(`[Telegram] Skipped ${articleId}: score (${r.score}) < min Telegram threshold (${TG_MIN_SCORE})`);
        await sql`
          INSERT INTO notify_targets (key, purpose, kind, enabled, note)
          VALUES ('telegram-content', 'content', 'log', true, 'Telegram @IndieRadarPro')
          ON CONFLICT (key) DO UPDATE SET enabled = true
        `;
        await sql`
          INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status)
          VALUES ('telegram-content', 'selected', ${articleId}, ${tgDedupe}, 'skipped')
          ON CONFLICT (target_key, dedupe_key) DO NOTHING
        `;

        // Record skipped for X distribution below threshold
        try {
          await ensureXNotifyTargets();
          const authorInfo = detectXAuthor({
            title: r.title,
            summary: r.summary,
            source_name: r.source_name,
          });
          const xTargetKey = authorInfo.isChinese && authorInfo.xHandle && authorInfo.confidence === "high"
            ? "x-personal-content"
            : "x-brand-content";
          const xDedupe = `${xTargetKey}:${dedupeKey}`;
          await sql`
            INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status)
            VALUES (${xTargetKey}, 'selected', ${articleId}, ${xDedupe}, 'skipped')
            ON CONFLICT (target_key, dedupe_key) DO NOTHING
          `;
        } catch (xErr) {
          console.error(`[X Post] Error recording below-threshold skipped delivery for ${articleId}:`, xErr);
        }
      } else {
        // 2. Check night silence (23:00 - 08:30 Asia/Shanghai)
        const nightDelay = getNightSilenceDelay(now);
        if (nightDelay) {
          console.log(`[Telegram] Night silence active (23:00-08:30); delaying ${articleId} to ${nightDelay.toISOString()}`);
          return { status: "retry", after: nightDelay, reason: "telegram night silence" };
        }

        // 3. Check daily cap (max 4 per 24h)
        const [{ count_24h }] = await sql<{ count_24h: number }[]>`
          SELECT count(*)::int AS count_24h FROM deliveries
          WHERE target_key = 'telegram-content' AND status = 'sent' AND sent_at > now() - interval '24 hours'`;
        if (count_24h >= TG_DAILY_MAX) {
          console.log(`[Telegram] Daily cap reached (${count_24h}/${TG_DAILY_MAX}); skipping ${articleId}`);
          await sql`
            INSERT INTO notify_targets (key, purpose, kind, enabled, note)
            VALUES ('telegram-content', 'content', 'log', true, 'Telegram @IndieRadarPro')
            ON CONFLICT (key) DO UPDATE SET enabled = true
          `;
          await sql`
            INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status)
            VALUES ('telegram-content', 'selected', ${articleId}, ${tgDedupe}, 'skipped')
            ON CONFLICT (target_key, dedupe_key) DO NOTHING
          `;
        } else {
          // 4. Check cooldown between posts (min 150 minutes = 2.5 hours)
          const [lastDelivery] = await sql<{ last_sent: string | null }[]>`
            SELECT max(sent_at)::text AS last_sent FROM deliveries
            WHERE target_key = 'telegram-content' AND status = 'sent'`;
          if (lastDelivery?.last_sent) {
            const lastSentDate = new Date(lastDelivery.last_sent);
            const elapsedMs = now.getTime() - lastSentDate.getTime();
            if (elapsedMs < TG_COOLDOWN_MS) {
              const nextSlot = new Date(lastSentDate.getTime() + TG_COOLDOWN_MS);
              const finalSlot = getNightSilenceDelay(nextSlot) || nextSlot;
              const waitMin = Math.round((finalSlot.getTime() - now.getTime()) / 60000);
              console.log(`[Telegram] 2.5h cooldown active; delaying ${articleId} by ${waitMin} min until ${finalSlot.toISOString()}`);
              return { status: "retry", after: finalSlot, reason: "telegram 2.5h cooldown" };
            }
          }

          // Passed all 4 guards! Send to Telegram channel & Discord Webhook
          const tgRes = await sendTelegramPost({
            chatId: TG_CHAT,
            titleZh: r.title,
            summaryZh: r.summary ?? "",
            reasonZh: r.reason,
            url: r.url,
            itemUrl: itemLink(articleId),
          });
          if (tgRes.ok) {
            await sql`
              INSERT INTO notify_targets (key, purpose, kind, enabled, note)
              VALUES ('telegram-content', 'content', 'log', true, 'Telegram @IndieRadarPro')
              ON CONFLICT (key) DO UPDATE SET enabled = true
            `;
            // A suppressed send reached nobody: record it as skipped, so it never starts the cooldown and
            // the deliveries table does not claim the channel got this article.
            await sql`
              INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status, sent_at, response)
              VALUES ('telegram-content', 'selected', ${articleId}, ${tgDedupe},
                ${tgRes.suppressed ? "skipped" : "sent"}, ${tgRes.suppressed ? null : now}, ${tgRes.suppressed ? (tgRes.reason ?? null) : null})
              ON CONFLICT (target_key, dedupe_key) DO NOTHING
            `;
            console.log(
              tgRes.suppressed
                ? `[Telegram] Suppressed selected article ${articleId}: ${r.title} (${tgRes.reason})`
                : `[Telegram] Pushed selected article ${articleId}: ${r.title} (msg: ${tgRes.messageId})`
            );

            // Also mirror to Discord webhook
            sendDiscordPost({
              titleZh: r.title,
              summaryZh: r.summary ?? "",
              reasonZh: r.reason,
              url: r.url,
            }).then(dRes => {
              if (dRes.ok) console.log(`[Discord] Mirrored selected article ${articleId} to Discord community`);
              else console.error(`[Discord] Error mirroring ${articleId}:`, dRes.error);
            }).catch(e => console.error(`[Discord] Webhook error:`, e));

            // Also mirror to X (dual-account distribution pipeline)
            try {
              await mirrorToX(r, articleId, dedupeKey);
            } catch (xErr) {
              console.error(`[X Post] Error pushing ${articleId}:`, xErr);
            }
          }
        }
      }
    }
  } catch (tgErr) {
    console.error(`[Telegram] Error pushing ${articleId}:`, tgErr);
  }

  return { status: targets.some((t) => t.status === "sent") ? "pushed" : "skipped", targets, reason: targets.length ? undefined : "no new target" };
}

/**
 * Mirrors a selected article to X (Twitter) enforcing strict mutual exclusion
 * between personal (@louis__cai) and brand (@IndieRadarPro) channels.
 */
export async function mirrorToX(
  r: {
    title: string;
    summary?: string | null;
    reason?: string | null;
    author?: string | null;
    url?: string | null;
    source_name?: string | null;
    language?: string | null;
    body_text?: string | null;
  },
  articleId: string,
  dedupeKey: string,
  db: any = sql
): Promise<{ ok: boolean; skipped?: boolean; targetKey?: string; reason?: string } | void> {
  const [alreadySentX] = await db`
    SELECT 1 FROM deliveries
    WHERE subject_id = ${articleId}
      AND target_key IN ('x-personal-content', 'x-brand-content')
      AND status = 'sent'
  `;
  if (alreadySentX) {
    console.log(`[X Post] Article ${articleId} was already sent by an X channel. Skipping to enforce strict mutual exclusion.`);
    return { ok: false, skipped: true, reason: "already_sent_x_mutual_exclusion" };
  }

  const authorInfo = detectXAuthor({
    author: r.author,
    url: r.url,
    title: r.title,
    summary: r.summary,
    source_name: r.source_name,
    language: r.language,
  });
  const xTargetKey = authorInfo.isChinese && authorInfo.xHandle && authorInfo.confidence === "high"
    ? "x-personal-content"
    : "x-brand-content";
  const xDedupe = `${xTargetKey}:${dedupeKey}`;
  const [existingX] = await db`SELECT 1 FROM deliveries WHERE dedupe_key = ${xDedupe}`;
  if (!existingX) {
    const xRes = await sendXPost({
      articleId,
      title: r.title,
      summary: r.summary,
      reason: r.reason,
      author: r.author,
      url: r.url,
      sourceName: r.source_name,
      language: r.language,
      bodyText: r.body_text,
      db,
    });
    if (xRes.ok) {
      await ensureXNotifyTargets(db);
      // Same rule as Telegram: a suppressed post is recorded as skipped, with its reason.
      await db`
        INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status, sent_at, response)
        VALUES (${xRes.targetKey}, 'selected', ${articleId}, ${xDedupe},
          ${xRes.suppressed ? "skipped" : "sent"}, ${xRes.suppressed ? null : new Date()}, ${xRes.suppressed ? (xRes.reason ?? null) : null})
        ON CONFLICT (target_key, dedupe_key) DO NOTHING
      `;
      console.log(
        xRes.suppressed
          ? `[X Post] Suppressed selected article ${articleId} (${xRes.targetKey}): ${xRes.reason}`
          : `[X Post] Pushed selected article ${articleId} to ${xRes.targetKey} (tweet: ${xRes.tweetId})`
      );
      return { ok: true, targetKey: xRes.targetKey };
    } else {
      const status = xRes.skipped ? "skipped" : "failed";
      await ensureXNotifyTargets(db);
      await db`
        INSERT INTO deliveries (target_key, subject_kind, subject_id, dedupe_key, status, response)
        VALUES (${xRes.targetKey}, 'selected', ${articleId}, ${xDedupe}, ${status}, ${xRes.reason ?? xRes.error ?? null})
        ON CONFLICT (target_key, dedupe_key) DO NOTHING
      `;
      console.log(`[X Post] ${status} for ${articleId} (${xRes.targetKey}): ${xRes.reason ?? xRes.error}`);
      return { ok: false, skipped: xRes.skipped, reason: xRes.reason ?? xRes.error, targetKey: xRes.targetKey };
    }
  }
}
