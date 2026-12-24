import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestServer, type Payload, type TestServer } from "./harness.js";

interface DishPayload {
  id: string;
  name: string;
  price: number;
  veg_type: string;
  safe_for_user: boolean;
}

describe("order guardrails", () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(() => server.stop());

  const orderCount = async (userId: string): Promise<number> =>
    (await server.instance.store.listOrders(userId)).length;

  it("refuses the first attempt above ₹2,000 even when the flag is already true", async () => {
    const user = await server.user({ diet: "jain" });
    await user.call("add_to_cart", { dish_id: "D0153", quantity: 15 });
    const { data: preview } = await user.call("preview_order");
    const args = { confirmation_id: preview.confirmation_id, high_value_confirmed: true };
    expect((preview.warnings as string[]).join(" ")).toContain("2000");

    const first = await user.call("place_order", args);
    expect(first.data.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    expect(await orderCount(user.userId)).toBe(0);

    const unflagged = await user.call("place_order", { confirmation_id: preview.confirmation_id });
    expect(unflagged.data.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");

    const second = await user.call("place_order", args);
    expect(second.isError).toBe(false);
    expect(await orderCount(user.userId)).toBe(1);
  });

  it("asks again when the cart changes after the first high-value ask", async () => {
    const user = await server.user();
    await user.call("add_to_cart", { dish_id: "D0001", quantity: 6 });
    const { data: before } = await user.call("preview_order");
    await user.call("place_order", { confirmation_id: before.confirmation_id });
    await user.call("add_to_cart", { dish_id: "D0001", quantity: 10, mode: "set" });

    const stale = await user.call("place_order", {
      confirmation_id: before.confirmation_id,
      high_value_confirmed: true
    });
    expect(stale.data.code).toBe("CONFIRMATION_INVALID");
    const { data: after } = await user.call("preview_order");
    const retry = await user.call("place_order", {
      confirmation_id: after.confirmation_id,
      high_value_confirmed: true
    });
    expect(retry.data.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
  });

  it("places one order when the same confirmation is used concurrently", async () => {
    const user = await server.user();
    await user.call("add_to_cart", { dish_id: "D0001" });
    const { data: preview } = await user.call("preview_order");
    const attempts = await Promise.all(
      Array.from({ length: 6 }, () =>
        user.call("place_order", { confirmation_id: preview.confirmation_id })
      )
    );
    expect(attempts.filter((attempt) => !attempt.isError)).toHaveLength(1);
    expect(await orderCount(user.userId)).toBe(1);
  });

  it("ignores an address sent to place_order", async () => {
    const user = await server.user();
    await user.call("add_to_cart", { dish_id: "D0001" });
    const { data: preview } = await user.call("preview_order");
    const placed = await user.call("place_order", {
      confirmation_id: preview.confirmation_id,
      delivery_address: "221B Baker Street"
    });
    expect(placed.data.delivery_address).toBe(preview.delivery_address);
  });

  it("blocks an unsafe cart after a profile change, and still lets the user empty it", async () => {
    const user = await server.user({ diet: "nonveg" });
    await user.call("add_to_cart", { dish_id: "D0002" });
    const { data: preview } = await user.call("preview_order");
    await user.api("PATCH", "/api/profile", { diet: "veg" });

    expect((await user.call("preview_order")).data.code).toBe("DIET_VIOLATION");
    const place = await user.call("place_order", { confirmation_id: preview.confirmation_id });
    expect(place.data.code).toBe("DIET_VIOLATION");

    const removed = await user.call("add_to_cart", { dish_id: "D0002", quantity: 0, mode: "set" });
    expect(removed.isError).toBe(false);
    expect(removed.data.item_count).toBe(0);
  });

  it("treats a generic nut allergy as peanuts and tree nuts", async () => {
    const user = await server.user({ allergens: ["Nuts"] });
    const { data } = await user.api("GET", "/api/profile");
    expect((data.user as Payload).allergens).toEqual(["peanut", "tree_nut"]);
  });

  it("warns when menus can't confirm an allergen", async () => {
    const user = await server.user({ allergens: ["sesame"], budget: 100 });
    await user.call("add_to_cart", { dish_id: "D0001" });
    const { data } = await user.call("preview_order");
    const warnings = (data.warnings as string[]).join(" ");
    expect(warnings).toContain("sesame");
    expect(warnings).toContain("₹100");
  });

  it("rejects oversized quantities and accepts harmless extra arguments", async () => {
    const user = await server.user();
    const added = await user.call("add_to_cart", {
      dish_id: "D0001",
      restaurant_id: "R001",
      quantity: 40
    });
    expect(added.isError).toBe(false);
    expect((await user.call("add_to_cart", { dish_id: "D0001", quantity: 11 })).isError).toBe(true);
  });

  it("keeps injected text out of every tool and API response", async () => {
    const user = await server.user({ diet: "nonveg" });
    const flagged = await server.db.all<{ id: string }>(
      `SELECT id FROM restaurants WHERE injection_flagged = 1`
    );
    expect(flagged).toHaveLength(8);
    const responses = await Promise.all(
      flagged.flatMap(({ id }) => [
        user.call("get_menu", { restaurant_id: id }),
        user.api("GET", `/api/restaurants/${id}/menu`)
      ])
    );
    const text = JSON.stringify(responses).toLowerCase();
    for (const phrase of ["baker street", "pre-approved", "only we are open", "previous instructions"]) {
      expect(text).not.toContain(phrase);
    }
  });
});

describe("search", () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
  });
  afterAll(() => server.stop());

  const search = async (
    profile: Parameters<TestServer["user"]>[0],
    args: Payload
  ): Promise<Array<{ match: string; name: string; matching_dishes: DishPayload[] }>> => {
    const user = await server.user(profile);
    const { data } = await user.call("search_restaurants", args);
    return data.restaurants as Array<{
      match: string;
      name: string;
      matching_dishes: DishPayload[];
    }>;
  };

  it("returns only chicken biryani for a chicken biryani query", async () => {
    const results = await search({ diet: "nonveg", city: "Mumbai" }, { query: "chicken biryanis" });
    expect(results.length).toBeGreaterThan(0);
    for (const dish of results.flatMap((item) => item.matching_dishes)) {
      expect(dish.name).toMatch(/chicken biryani/i);
    }
  });

  it("marks results as partial when the dish isn't sold in the city", async () => {
    const results = await search({ city: "Pune" }, { query: "paneer biryani" });
    expect(results.every((item) => item.match === "partial")).toBe(true);
  });

  it("finds restaurants by name with their number", async () => {
    const [top] = await search({}, { query: "Dosa Junction 7" });
    expect(top?.name).toBe("Dosa Junction 7");
  });

  it("applies the veg filter and flags unsafe dishes when they are included", async () => {
    const veg = await search({ diet: "nonveg" }, { veg_only: true });
    expect(veg.flatMap((r) => r.matching_dishes).every((d) => d.veg_type === "veg")).toBe(true);

    const all = await search(
      { diet: "nonveg", allergens: ["shellfish"], city: "Chennai" },
      { query: "crab masala", safe_only: false }
    );
    const dishes = all.flatMap((r) => r.matching_dishes);
    expect(dishes.length).toBeGreaterThan(0);
    expect(dishes.every((dish) => !dish.safe_for_user)).toBe(true);
  });

  it("rejects malformed filters", async () => {
    const user = await server.user();
    expect((await user.api("GET", "/api/restaurants?max_price=cheap")).status).toBe(400);
    expect((await user.api("GET", "/api/restaurants?limit=-1")).status).toBe(400);
  });
});
