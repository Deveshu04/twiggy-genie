import type { Response } from "express";

export type UserStreamEventName = "connected" | "cart_updated" | "order_created" | "order_updated" | "group_updated";

export class UserEventBus {
  private readonly subscribers = new Map<string, Set<Response>>();

  public subscribe(userId: string, res: Response): () => void {
    let userSubs = this.subscribers.get(userId);
    if (!userSubs) {
      userSubs = new Set();
      this.subscribers.set(userId, userSubs);
    }
    userSubs.add(res);

    this.writeEvent(res, "connected", { userId, timestamp: new Date().toISOString() });

    const keepAlive = setInterval(() => {
      if (!res.writableEnded) {
        res.write(": ping\n\n");
      }
    }, 15000);

    return () => {
      clearInterval(keepAlive);
      const current = this.subscribers.get(userId);
      if (current) {
        current.delete(res);
        if (current.size === 0) {
          this.subscribers.delete(userId);
        }
      }
    };
  }

  public publish(userId: string, event: UserStreamEventName, payload: unknown): void {
    const userSubs = this.subscribers.get(userId);
    if (!userSubs || userSubs.size === 0) {
      return;
    }
    for (const res of userSubs) {
      if (!res.writableEnded) {
        this.writeEvent(res, event, payload);
      }
    }
  }

  private writeEvent(res: Response, event: string, payload: unknown): void {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  }
}
