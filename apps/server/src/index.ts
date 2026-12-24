import { createDbExecutor, seedDatabase } from "@twiggy/db";
import dotenv from "dotenv";
import { resolve } from "node:path";
import { createTwiggyApp } from "./app.js";
import { assertAuthConfigured } from "./auth.js";

dotenv.config({ path: resolve(process.cwd(), ".env") });
dotenv.config({ path: resolve(process.cwd(), "../../.env") });

async function main(): Promise<void> {
  assertAuthConfigured();
  const db = await createDbExecutor();
  const seedSummary = await seedDatabase(db);
  console.log(
    `[twiggy-server] Seed ready: ${seedSummary.restaurantsCount} restaurants, ${seedSummary.dishesCount} dishes (${seedSummary.flaggedCount} descriptions had injected text removed)`
  );

  const instance = createTwiggyApp({ db });
  const port = Number(process.env.API_PORT || process.env.PORT || "3001");

  const server = instance.app.listen(port, () => {
    const address = server.address();
    const actualPort =
      address && typeof address === "object" ? address.port : port;
    instance.setPort(actualPort);
    instance.startSimulator();
    console.log(
      `[twiggy-server] Commerce API + MCP server listening on http://127.0.0.1:${actualPort} (MCP endpoint: /mcp)`
    );
  });

  const shutdown = (): void => {
    instance.stopSimulator();
    server.close(() => {
      void db.close().then(() => process.exit(0));
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error: unknown) => {
  console.error("[twiggy-server] Fatal startup error:", error);
  process.exit(1);
});
