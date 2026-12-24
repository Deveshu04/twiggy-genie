import { DomainError } from "@twiggy/db";

export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetsAt: number }>();

  public constructor(
    private readonly limit: number,
    private readonly windowMs: number
  ) {}

  public check(key: string): void {
    const now = Date.now();
    if (this.hits.size > 5000) {
      for (const [entryKey, entry] of this.hits) {
        if (entry.resetsAt <= now) {
          this.hits.delete(entryKey);
        }
      }
    }
    const entry = this.hits.get(key);
    if (!entry || entry.resetsAt <= now) {
      this.hits.set(key, { count: 1, resetsAt: now + this.windowMs });
      return;
    }
    entry.count += 1;
    if (entry.count > this.limit) {
      const seconds = Math.ceil((entry.resetsAt - now) / 1000);
      throw new DomainError("RATE_LIMITED", 429, `Too many attempts. Try again in ${seconds} seconds.`);
    }
  }

  public clear(key: string): void {
    this.hits.delete(key);
  }
}
