import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type TestServer, type TestUser } from "./harness.js";

describe("order lifecycle, isolation and groups", () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(() => server.stop());

  const placeOrder = async (user: TestUser, dishId = "D0001"): Promise<string> => {
    await user.call("add_to_cart", { dish_id: dishId });
    const { data: preview } = await user.call("preview_order");
    const { data } = await user.call("place_order", { confirmation_id: preview.confirmation_id });
    return String(data.order_id);
  };

  it("moves through every stage once, even when many callers advance orders", async () => {
    const user = await server.user();
    const orderId = await placeOrder(user);
    await server.db.run(`UPDATE orders SET placed_at = $1 WHERE id = $2`, [
      new Date(Date.now() - 45_000).toISOString(),
      orderId
    ]);
    await Promise.all(
      Array.from({ length: 5 }, () => server.instance.store.advanceEligibleOrders(10))
    );
    const order = await server.instance.store.getOrder(user.userId, orderId);
    expect(order.events.map((event) => event.status)).toEqual([
      "PLACED",
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED"
    ]);
  });

  it("never revives a cancelled order", async () => {
    const user = await server.user();
    const orderId = await placeOrder(user);
    await Promise.all([
      user.call("cancel_order", { order_id: orderId }),
      ...Array.from({ length: 3 }, () => server.instance.store.advanceOrderStep(orderId))
    ]);
    const order = await server.instance.store.getOrder(user.userId, orderId);
    const last = order.events.at(-1)?.status;
    expect(order.status).toBe(last);
    if (order.status === "CANCELLED") {
      await server.instance.store.advanceEligibleOrders(0.0001);
      expect((await server.instance.store.getOrder(user.userId, orderId)).status).toBe("CANCELLED");
    }
  });

  it("keeps other users' writes when a transaction fails", async () => {
    const user = await server.user();
    await user.call("add_to_cart", { dish_id: "D0001" });
    const [, ...created] = await Promise.all([
      server.db
        .transaction(async (tx) => {
          await tx.run(`UPDATE users SET name = 'x' WHERE id = $1`, [user.userId]);
          await new Promise((done) => setTimeout(done, 30));
          throw new Error("roll back");
        })
        .catch(() => undefined),
      server.user(),
      server.user()
    ]);
    for (const other of created) {
      expect((await other.api("GET", "/api/profile")).status).toBe(200);
    }
  });

  it("hides orders and carts from other users", async () => {
    const owner = await server.user();
    const stranger = await server.user();
    const orderId = await placeOrder(owner);
    expect((await stranger.call("track_order", { order_id: orderId })).isError).toBe(true);
    expect((await stranger.call("cancel_order", { order_id: orderId })).isError).toBe(true);
    expect((await stranger.api("GET", `/api/orders/${orderId}`)).status).toBe(403);
    expect((await fetch(`${server.baseUrl}/api/events?token=${owner.token}`)).status).toBe(401);
  });

  it("remembers the most ordered restaurant and its dishes", async () => {
    const user = await server.user({ diet: "jain" });
    await placeOrder(user, "D0003");
    await placeOrder(user, "D0003");
    await placeOrder(user, "D0153");
    const prefs = await server.instance.store.getUserPreferences(user.userId);
    expect(prefs?.favoriteRestaurantId).toBe("R001");
    expect(prefs?.usualItems[0]?.dishId).toBe("D0003");
    expect(prefs?.lastOrderSummary).toContain("from Dosa Junction 7");
  });

  it("limits repeated login attempts", async () => {
    const attempt = (address = "203.0.113.1"): Promise<Response> =>
      fetch(`${server.baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Forwarded-For": address },
        body: JSON.stringify({ email: "nobody@example.com", password: "wrong" })
      });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push((await attempt()).status);
    }
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
    expect((await attempt("203.0.113.2")).status).toBe(401);
  });

  it("lets friends add safe dishes to the host's cart until the order is placed", async () => {
    const host = await server.user({ allergens: ["peanut"] });
    const { data } = await host.api("POST", "/api/groups", { restaurant_id: "R001" });
    const { code } = data.group as { code: string };
    const guest = (body: unknown): Promise<Response> =>
      fetch(`${server.baseUrl}/api/groups/${code}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });

    const view = await (await fetch(`${server.baseUrl}/api/groups/${code}`)).text();
    expect(view).not.toContain(host.userId);

    expect((await guest({ name: "Priya", dish_id: "D0001", quantity: 2 })).status).toBe(201);
    const refused = await guest({ name: "Priya", dish_id: "D0002" });
    expect(refused.status).toBe(409);
    expect(await refused.text()).not.toMatch(/peanut|allergen|diet/i);
    expect((await guest({ name: "Priya", dish_id: "D0153" })).status).toBe(400);

    const cart = await host.call("view_cart");
    expect(cart.data.item_count).toBe(2);
    const { data: preview } = await host.call("preview_order");
    await host.call("place_order", { confirmation_id: preview.confirmation_id });
    expect((await guest({ name: "Priya", dish_id: "D0001" })).status).toBe(409);
  });
});
