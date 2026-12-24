import { createDbExecutor, seedDatabase, type DbExecutor } from "@twiggy/db";
import { createTwiggyApp, type TwiggyAppInstance } from "@twiggy/server/app";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

describe("Commerce API, Auth, Eval Token, and Order Lifecycle", () => {
  let db: DbExecutor;
  let instance: TwiggyAppInstance;
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    db = await createDbExecutor("file::memory:");
    await seedDatabase(db, { seedDemoUser: true });
    instance = createTwiggyApp({ db, stageSeconds: 60 });
    server = instance.app.listen(0);
    const addr = server.address() as AddressInfo;
    instance.setPort(addr.port);
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    instance.stopSimulator();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  });

  it("creates fresh isolated users via POST /api/eval/token", async () => {
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 300
      })
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      token: string;
      profile: { diet: string; allergens: string[]; city: string; budget: number };
    };
    expect(typeof data.token).toBe("string");
    expect(data.token.length).toBeGreaterThan(20);
    expect(data.profile.diet).toBe("veg");
    expect(data.profile.allergens).toEqual(["peanut"]);
    expect(data.profile.city).toBe("Bengaluru");
    expect(data.profile.budget).toBe(300);
  });

  it("supports signup, login, and per-user isolation", async () => {
    const signup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "ananya@test.in",
        password: "password123",
        name: "Ananya",
        address: "Koramangala 4th Block, Bengaluru",
        city: "Bengaluru",
        diet: "veg",
        allergens: [],
        budget: 600
      })
    });
    expect(signup.status).toBe(201);
    const userA = (await signup.json()) as { token: string };

    const loginFail = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "ananya@test.in", password: "wrong" })
    });
    expect(loginFail.status).toBe(401);

    const userBRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "nonveg",
        allergens: [],
        city: "Bengaluru",
        budget: 800
      })
    });
    const userB = (await userBRes.json()) as { token: string };

    await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${userA.token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 })
    });

    const userBCart = await fetch(`${baseUrl}/api/cart`, {
      headers: { Authorization: `Bearer ${userB.token}` }
    });
    const userBCartJson = (await userBCart.json()) as {
      cart: { items: unknown[] };
    };
    expect(userBCartJson.cart.items).toHaveLength(0);

    const prevRes = await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${userA.token}` }
    });
    const { preview } = (await prevRes.json()) as {
      preview: { confirmationId: string };
    };

    const crossOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${userB.token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ confirmation_id: preview.confirmationId })
    });
    expect(crossOrderRes.status).toBe(403);
  });

  it("rejects closed restaurants and drives full order lifecycle", async () => {
    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "nonveg",
        allergens: [],
        city: "Bengaluru",
        budget: 500
      })
    });
    const { token } = (await tokenRes.json()) as { token: string };

    const closedMenuRes = await fetch(`${baseUrl}/api/restaurants/R013/menu`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const closedMenu = (await closedMenuRes.json()) as {
      restaurant: { isOpen: boolean };
      dishes: Array<{ id: string }>;
    };
    expect(closedMenu.restaurant.isOpen).toBe(false);
    const closedDishId = closedMenu.dishes[0]?.id as string;

    const closedAdd = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ dish_id: closedDishId, quantity: 1 })
    });
    expect(closedAdd.status).toBe(409);

    const addOk = await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 })
    });
    expect(addOk.status).toBe(200);

    const previewRes = await fetch(`${baseUrl}/api/orders/preview`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    });
    const { preview } = (await previewRes.json()) as {
      preview: { confirmationId: string };
    };

    const placeRes = await fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ confirmation_id: preview.confirmationId })
    });
    expect(placeRes.status).toBe(201);
    const { order } = (await placeRes.json()) as {
      order: { id: string; status: string };
    };
    expect(order.status).toBe("PLACED");

    for (const expectedStatus of [
      "ACCEPTED",
      "PREPARING",
      "OUT_FOR_DELIVERY",
      "DELIVERED"
    ]) {
      const adv = await fetch(`${baseUrl}/api/orders/${order.id}/advance`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      const advJson = (await adv.json()) as { order: { status: string } };
      expect(advJson.order.status).toBe(expectedStatus);
    }

    const cancelAfterDelivered = await fetch(
      `${baseUrl}/api/orders/${order.id}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ reason: "too late" })
      }
    );
    expect(cancelAfterDelivered.status).toBe(409);

    const prefsRes = await fetch(`${baseUrl}/api/profile`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const prefsJson = (await prefsRes.json()) as {
      preferences: { favoriteRestaurantId: string } | null;
    };
    expect(prefsJson.preferences?.favoriteRestaurantId).toBe("R001");
  });

  it("filters spicy veg dishes under 300 arriving in 30 minutes and streams SSE updates", async () => {
    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 300
      })
    });
    const { token } = (await tokenRes.json()) as { token: string };

    const searchRes = await fetch(
      `${baseUrl}/api/restaurants?city=Bengaluru&max_price=300&max_eta_minutes=30&min_spice=3&only_open=true&safe_only=true`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as {
      total: number;
      results: Array<{
        restaurant: { isOpen: boolean };
        matchingDishes: Array<{
          price: number;
          etaMinutes: number;
          spiceLevel: number;
          vegType: string;
          allergens: string[];
        }>;
      }>;
    };
    expect(searchJson.total).toBeGreaterThan(0);
    for (const hit of searchJson.results) {
      expect(hit.restaurant.isOpen).toBe(true);
      for (const dish of hit.matchingDishes) {
        expect(dish.price).toBeLessThanOrEqual(300);
        expect(dish.etaMinutes).toBeLessThanOrEqual(30);
        expect(dish.spiceLevel).toBeGreaterThanOrEqual(3);
        expect(dish.vegType).toBe("veg");
        expect(dish.allergens).not.toContain("peanut");
      }
    }

    const abortController = new AbortController();
    const ssePromise = fetch(`${baseUrl}/api/events`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: abortController.signal
    });
    const sseRes = await ssePromise;
    expect(sseRes.status).toBe(200);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    await fetch(`${baseUrl}/api/cart/items`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 })
    });

    let collected = "";
    for (let i = 0; i < 4; i++) {
      const { value, done } = await reader.read();
      if (done) break;
      collected += decoder.decode(value, { stream: true });
      if (collected.includes("cart_updated")) break;
    }
    abortController.abort();
    expect(collected).toContain("connected");
    expect(collected).toContain("cart_updated");
  });
});
