import { createDbExecutor } from "@twiggy/db";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { RateLimiter } from "../apps/server/src/rate-limit.js";

describe("shared rate limits", () => {
  it("counts attempts from every copy of the server together", async () => {
    const db = await createDbExecutor(process.env.TEST_DATABASE_URL || "file::memory:");
    const key = randomUUID();
    const copies = [new RateLimiter("login", 10, 60_000, db), new RateLimiter("login", 10, 60_000, db)];
    const results = await Promise.allSettled(
      Array.from({ length: 24 }, (_, i) => copies[i % 2]!.check(key))
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(10);

    await new RateLimiter("chat", 10, 60_000, db).check(key);
    await copies[0]!.clear(key);
    await copies[1]!.check(key);
    await db.close();
  });

  it("starts again after the window ends", async () => {
    const db = await createDbExecutor(process.env.TEST_DATABASE_URL || "file::memory:");
    const limiter = new RateLimiter("short", 1, 300, db);
    const key = randomUUID();
    await limiter.check(key);
    await expect(limiter.check(key)).rejects.toThrow("Too many attempts");
    await new Promise((done) => setTimeout(done, 350));
    await limiter.check(key);
    await db.close();
  });
});
