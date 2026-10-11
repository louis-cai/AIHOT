import { pushSelected } from "@aihot/backend/notify/selected";
import { closeDb } from "@aihot/backend/db";

async function main() {
  const outcome = await pushSelected("eboszqd7gnza9okw9g32mu570");
  console.log("Push outcome:", outcome);
  await closeDb();
}

main();
