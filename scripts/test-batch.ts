import { extractArticleBody } from "@aihot/backend/content/extract";
import { analyzeArticle } from "@aihot/backend/editorial/analyze";
import { sql, closeDb } from "@aihot/backend/db";

async function main() {
  const rows = await sql`SELECT id, title, url FROM articles WHERE source_id IN ('rss-product-hunt', 'rss-v2ex-create') ORDER BY id DESC LIMIT 3`;
  for (const row of rows) {
    console.log("\n=================================");
    console.log("Testing:", row.id, row.title);
    try {
      await extractArticleBody(row.id);
      const res = await analyzeArticle(row.id);
      console.log("Relevance:", res?.output?.relevance);
      console.log("Selected:", res?.output?.selected);
      console.log("Scores:", res?.output?.scores, "Score:", res?.output?.score);
      console.log("TitleZh:", res?.output?.titleZh);
      console.log("SummaryZh:", res?.output?.summaryZh);
      console.log("ReasonZh:", res?.output?.reasonZh);
    } catch (e) {
      console.error("Error:", e);
    }
  }
  await closeDb();
}

main();
