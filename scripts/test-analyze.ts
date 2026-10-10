import { analyzeArticle } from "@aihot/backend/editorial/analyze";
import { sql, closeDb } from "@aihot/backend/db";

async function main() {
  const [row] = await sql`SELECT id, title FROM articles ORDER BY id DESC LIMIT 1`;
  console.log("Analyzing article:", row.id, row.title);
  try {
    const res = await analyzeArticle(row.id);
    console.log("Result:", JSON.stringify(res, null, 2));
  } catch (e) {
    console.error("Analysis error:", e);
  } finally {
    await closeDb();
  }
}

main();
