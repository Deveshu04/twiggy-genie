import { createDbExecutor } from "@twiggy/db";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createTwiggyApp } from "./app.js";
import { assertAuthConfigured } from "./auth.js";

let running: Promise<string> | null = null;

async function start(): Promise<string> {
  assertAuthConfigured();
  const databaseUrl = process.env.DATABASE_URL ?? "";
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    throw new Error("DATABASE_URL must point to Postgres when the API runs inside the web app.");
  }
  const instance = createTwiggyApp({
    db: await createDbExecutor(databaseUrl, { createSchema: false }),
    sharedRateLimits: true
  });
  const server = instance.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  instance.setPort(port);
  return `http://127.0.0.1:${port}`;
}

export function startEmbeddedApi(): Promise<string> {
  running ??= start().catch((error: unknown) => {
    running = null;
    throw error;
  });
  return running;
}
