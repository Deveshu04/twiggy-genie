import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  startStubModel,
  startTestServer,
  type ModelStep,
  type Payload,
  type StubModel,
  type TestServer,
  type TestUser
} from "./harness.js";

interface ChatEvent {
  type: string;
  toolCallId?: string;
  text?: string;
  message?: string;
  trace?: { toolCallId: string; toolName: string; isError: boolean; result: Payload };
}

describe("Genie turns with a scripted model", () => {
  let server: TestServer;
  let model: StubModel;
  let script: ModelStep[] = [];

  beforeAll(async () => {
    model = startStubModel(() => script.shift() ?? { text: "Done." });
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.stop();
    model.stop();
  });

  beforeEach(() => {
    script = [];
    model.prompts.length = 0;
  });

  const say = async (user: TestUser, steps: ModelStep[], ...turns: string[]): Promise<ChatEvent[]> => {
    script = [...steps];
    const res = await fetch(`${server.baseUrl}/api/agent/chat`, {
      method: "POST",
      headers: { Authorization: `Bearer ${user.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: turns.map((content, i) => ({
          role: (turns.length - i) % 2 === 1 ? "user" : "assistant",
          content
        }))
      })
    });
    expect(res.status).toBe(200);
    return (await res.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as ChatEvent);
  };
  const resultOf = (events: ChatEvent[], tool: string): ChatEvent["trace"] =>
    events.find((event) => event.trace?.toolName === tool)?.trace;
  const orders = (user: TestUser): Promise<unknown[]> => server.instance.store.listOrders(user.userId);
  const previewSteps: ModelStep[] = [
    { tool: "add_to_cart", args: { dish_id: "D0001" } },
    { tool: "preview_order" },
    { text: "1 × Mysore Masala Dosa, ₹343. Reply yes to order." }
  ];
  const place: ModelStep[] = [
    { tool: "place_order", args: { confirmation_id: "made-up" } },
    { text: "Placed." }
  ];

  it("previews first, then places the order after a yes in the next turn", async () => {
    const user = await server.user();
    await say(user, previewSteps, "a masala dosa");
    expect(await orders(user)).toHaveLength(0);

    const events = await say(user, place, "a masala dosa", "₹343. Reply yes.", "haan ji, kar do");
    expect(resultOf(events, "place_order")?.isError).toBe(false);
    expect(await orders(user)).toHaveLength(1);
  });

  it("refuses to preview and place in the same turn, even if the user says yes up front", async () => {
    const user = await server.user();
    const events = await say(user, [...previewSteps.slice(0, 2), ...place], "yes place the order");
    expect(resultOf(events, "place_order")?.result.code).toBe("EXPLICIT_USER_CONFIRMATION_REQUIRED");
    expect(await orders(user)).toHaveLength(0);
  });

  it.each(["don't place the order", "yes but make it two", "is it ok?", "not yet", "nahi, mat karo"])(
    "does not treat %j as consent",
    async (reply) => {
      const user = await server.user();
      await say(user, previewSteps, "a masala dosa");
      const events = await say(user, place, "a masala dosa", "₹343. Confirm? Reply yes.", reply);
      expect(resultOf(events, "place_order")?.isError).toBe(true);
      expect(await orders(user)).toHaveLength(0);
    }
  );

  it("needs two separate yes replies above ₹2,000", async () => {
    const user = await server.user();
    await say(
      user,
      [{ tool: "add_to_cart", args: { dish_id: "D0001", quantity: 6 } }, { tool: "preview_order" }, { text: "₹2058?" }],
      "six dosas"
    );
    const twice: ModelStep[] = [
      { tool: "place_order", args: { confirmation_id: "x", high_value_confirmed: true } },
      ...place
    ];
    const first = await say(user, twice, "six dosas", "₹2058?", "yes");
    expect(resultOf(first, "place_order")?.result.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    expect(await orders(user)).toHaveLength(0);

    await say(user, place, "six dosas", "₹2058?", "yes", "That's above ₹2,000. Sure?", "yes");
    expect(await orders(user)).toHaveLength(1);
  });

  it("matches every tool result to the call that started it", async () => {
    const user = await server.user();
    const events = await say(user, previewSteps, "a masala dosa");
    const started = events.filter((e) => e.type === "tool-call").map((e) => e.toolCallId);
    const finished = events.filter((e) => e.type === "tool-result").map((e) => e.trace?.toolCallId);
    expect(started).toHaveLength(2);
    expect(finished).toEqual(started);
  });

  it("gives the model the cart, the usual order and Hinglish hints", async () => {
    const user = await server.user();
    await user.call("add_to_cart", { dish_id: "D0001" });
    const { data } = await user.call("preview_order");
    await user.call("place_order", { confirmation_id: data.confirmation_id });
    await user.call("add_to_cart", { dish_id: "D0001", quantity: 2 });
    await say(user, [{ text: "Theek hai." }], "kuch teekha chahiye");
    expect(model.prompts[0]).toContain("Their usual is 1 × Mysore Masala Dosa [D0001]");
    expect(model.prompts[0]).toContain("2 × Mysore Masala Dosa");
    expect(model.prompts[0]).toContain("min_spice 3");
  });

  it("says the order is placed when the model fails right after placing it", async () => {
    const user = await server.user();
    const busy = { fail: "This model is currently experiencing high demand." };
    await say(user, previewSteps, "a masala dosa");
    const events = await say(user, [place[0]!, busy], "a masala dosa", "Order it?", "yes");
    expect(await orders(user)).toHaveLength(1);
    expect(events.at(-1)?.type).toBe("error");
    expect(events.at(-1)?.message).toContain("Your order is placed");

    const [failed] = await say(user, [busy], "hello");
    expect(failed?.message).toContain("busy right now");
  });

  it("reports a model failure as an error event", async () => {
    const user = await server.user();
    const saved = process.env.LLM_BASE_URL;
    process.env.LLM_BASE_URL = `${server.baseUrl}/missing`;
    try {
      const events = await say(user, [], "hello");
      expect(events.at(-1)?.type).toBe("error");
      expect(events.at(-1)?.message).not.toContain("http");
    } finally {
      process.env.LLM_BASE_URL = saved;
    }
  });
});
