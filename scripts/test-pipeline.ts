import { extractArticleBody } from "@aihot/backend/content/extract";
import { analyzeArticle } from "@aihot/backend/editorial/analyze";
import { sql, closeDb } from "@aihot/backend/db";

async function main() {
  const [row] = await sql`SELECT id, title, url FROM articles ORDER BY id DESC LIMIT 1`;
  console.log("Processing article:", row.id, row.title, row.url);
  try {
    const extractRes = await extractArticleBody(row.id);
    console.log("Extraction status:", extractRes);

    const res = await analyzeArticle(row.id);
    console.log("Analysis Result:", JSON.stringify(res, null, 2));
  } catch (e) {
    console.error("Pipeline error:", e);
  } finally {
    await closeDb();
  }
}

main();
