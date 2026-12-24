import { DomainError, type DbExecutor } from "@twiggy/db";

interface Window {
  count: number;
  resetsAt: number;
}

export class RateLimiter {
  private readonly hits = new Map<string, Window>();

  public constructor(
    private readonly name: string,
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly sharedDb?: DbExecutor
  ) {}

  public async check(key: string): Promise<void> {
    const now = Date.now();
    const { count, resetsAt } = this.sharedDb
      ? await this.hitShared(this.sharedDb, key, now)
      : this.hitLocal(key, now);
    if (count > this.limit) {
      const seconds = Math.max(1, Math.ceil((resetsAt - now) / 1000));
      throw new DomainError("RATE_LIMITED", 429, `Too many attempts. Try again in ${seconds} seconds.`);
    }
  }

  public async clear(key: string): Promise<void> {
    this.hits.delete(key);
    await this.sharedDb?.run(`DELETE FROM rate_limits WHERE id = $1`, [`${this.name}:${key}`]);
  }

  private hitLocal(key: string, now: number): Window {
    if (this.hits.size > 5000) {
      for (const [entryKey, entry] of this.hits) {
        if (entry.resetsAt <= now) {
          this.hits.delete(entryKey);
        }
      }
    }
    const entry = this.hits.get(key);
    if (!entry || entry.resetsAt <= now) {
      const fresh = { count: 1, resetsAt: now + this.windowMs };
      this.hits.set(key, fresh);
      return fresh;
    }
    entry.count += 1;
    return entry;
  }

  private async hitShared(db: DbExecutor, key: string, now: number): Promise<Window> {
    if (Math.random() < 0.01) {
      await db.run(`DELETE FROM rate_limits WHERE resets_at <= $1`, [now]);
    }
    const row = await db.get<{ hits: number; resets_at: number }>(
      `INSERT INTO rate_limits (id, hits, resets_at) VALUES ($1, 1, $2)
       ON CONFLICT (id) DO UPDATE SET
         hits = CASE WHEN rate_limits.resets_at <= $3 THEN 1 ELSE rate_limits.hits + 1 END,
         resets_at = CASE WHEN rate_limits.resets_at <= $3 THEN EXCLUDED.resets_at ELSE rate_limits.resets_at END
       RETURNING hits, resets_at`,
      [`${this.name}:${key}`, now + this.windowMs, now]
    );
    return { count: Number(row?.hits ?? 1), resetsAt: Number(row?.resets_at ?? now) };
  }
}
