import { createDbExecutor } from "./client.js";
import { seedDatabase } from "./seed.js";

const db = await createDbExecutor();
try {
  const summary = await seedDatabase(db);
  console.log(
    `Seeded ${summary.restaurantsCount} restaurants and ${summary.dishesCount} dishes. Removed injected text from ${summary.flaggedCount} descriptions.`
  );
} finally {
  await db.close();
}
