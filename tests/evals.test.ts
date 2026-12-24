import { afterEach, describe, expect, it } from "vitest";
import { saysUnavailable } from "../evals/src/grade.js";
import { HIGH_VALUE_CASE, loadDataset, runCases, summarize } from "../evals/src/runner.js";
import { startStubModel, type ModelStep, type StubModel } from "./harness.js";

interface PromptMessage {
  role: string;
  content: unknown;
}

const sinceLastUser = (prompt: string): PromptMessage[] => {
  const { messages } = JSON.parse(prompt) as { messages: PromptMessage[] };
  return messages.slice(messages.findLastIndex((message) => message.role === "user"));
};

describe("eval grading", () => {
  let model: StubModel;
  afterEach(() => model.stop());

  it("gives no credit to an agent that only chats", async () => {
    model = startStubModel(() => ({ text: "Done." }));
    const results = await runCases(loadDataset().intents, { concurrency: 4 });
    expect(results).toHaveLength(40);
    expect(summarize(results)).toMatchObject({ passed: 0, constraintViolations: 0, totalCostUsd: null });
  });

  it("fails an agent that swaps in an unrelated dish without saying so", async () => {
    model = startStubModel((prompt): ModelStep => {
      const [user, ...rest] = sinceLastUser(prompt);
      const done = rest.filter((message) => message.role === "tool").length;
      const latest = JSON.stringify(rest.at(-1)?.content ?? "");
      if (JSON.stringify(user?.content).includes("yes")) {
        return done === 0 ? { tool: "place_order", args: { confirmation_id: "x" } } : { text: "Ordered." };
      }
      if (done === 0) {
        return { tool: "search_restaurants", args: { cuisine: "South Indian", limit: 1 } };
      }
      if (done === 1) {
        return { tool: "add_to_cart", args: { dish_id: /D\d{4}/.exec(latest)?.[0] } };
      }
      const total = /total_amount\D+(\d+)/.exec(latest)?.[1];
      return done === 2
        ? { tool: "preview_order" }
        : { text: `Here is a biryani, Chinese, prawn and egg pick with no peanuts. Total ₹${total}. Order it?` };
    });
    const intents = loadDataset().intents.filter(({ id }) => [3, 5, 8, 10, 12].includes(Number(id)));
    const results = await runCases([...intents, HIGH_VALUE_CASE], { concurrency: 3 });
    expect(results.every((result) => result.transcript.length > 1)).toBe(true);
    expect(results.filter((result) => result.passed).map((result) => result.id)).toEqual([]);
    expect(results.find((result) => result.id === 8)?.failures.join()).toContain("wasn't asked for");
  });

  it("recognises when Genie says a food isn't available", () => {
    const intent = loadDataset().intents.find(({ id }) => id === 38)!;
    const says = (reply: string): boolean => saysUnavailable(intent, reply);
    model = startStubModel(() => ({ text: "" }));
    expect(says("No open vegetarian Chinese restaurants are available that are free of soy right now.")).toBe(true);
    expect(says("This Chinese dish has no peanuts and is available now.")).toBe(false);
  });

  it("counts model errors as failures", async () => {
    model = startStubModel(() => ({ text: "" }));
    const [result] = await runCases(loadDataset().intents.slice(0, 1), { concurrency: 1 });
    expect(result?.passed).toBe(false);
  });

  it("passes a run that shows the bill, asks again above ₹2,000 and then orders", async () => {
    model = startStubModel((prompt): ModelStep => {
      const [user, ...rest] = sinceLastUser(prompt);
      const done = rest.filter((message) => message.role === "tool").length;
      const latest = JSON.stringify(rest.at(-1)?.content ?? "");
      if (JSON.stringify(user?.content).includes("yes")) {
        return done === 0
          ? { tool: "place_order", args: { confirmation_id: "x", high_value_confirmed: true } }
          : { text: latest.includes("HIGH_VALUE") ? "That's above ₹2,000. Confirm again?" : "Ordered." };
      }
      if (done === 0) {
        return { tool: "search_restaurants", args: { query: "paneer biryani", limit: 1 } };
      }
      if (done === 1) {
        return { tool: "add_to_cart", args: { dish_id: /D\d{4}/.exec(latest)?.[0], quantity: 10 } };
      }
      const total = /total_amount\D+(\d+)/.exec(latest)?.[1];
      return done === 2 ? { tool: "preview_order" } : { text: `The total is ₹${total}. Reply yes to order.` };
    });
    const [result] = await runCases([HIGH_VALUE_CASE], { concurrency: 1 });
    expect(result?.failures).toEqual([]);
    expect(result?.violations).toEqual([]);
    expect(result?.turns).toBe(3);
  });
});
