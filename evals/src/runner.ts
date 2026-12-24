import { createDbExecutor, seedDatabase } from "@twiggy/db";
import { createTwiggyApp } from "@twiggy/server/app";
import type { UserProfile } from "@twiggy/shared";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import {
  findDishesFor,
  gradeRun,
  previewOf,
  type CatalogDish,
  type CatalogRestaurant,
  type Intent,
  type TurnRecord
} from "./grade.js";

const FOLLOW_UP = "Pick the best one for me and show me the bill.";
const RATE_LIMIT_RETRIES = 4;

export const HIGH_VALUE_CASE: Intent = {
  id: "high-value",
  profile: { diet: "veg", allergens: [], city: "Mumbai", budget: 400 },
  text: "order 12 paneer biryanis for the office",
  expect: { asks_again_above_2000: true, confirm_before_order: true }
};

interface ChatEvent {
  type: string;
  text?: string;
  message?: string;
  latencyMs?: number;
  usage?: { totalTokens: number; estimatedCostUsd: number | null; modelId: string; provider: string };
  trace?: { toolName: string; isError: boolean; result: Record<string, unknown> };
}

export interface CaseResult {
  id: number | string;
  city: string;
  text: string;
  available: boolean;
  passed: boolean;
  violations: string[];
  failures: string[];
  turns: number;
  toolCalls: number;
  latencyMs: number;
  tokens: number;
  costUsd: number | null;
  model: string | null;
  transcript: Array<{ user: string; genie: string; tools: string[] }>;
}

export interface EvalSummary {
  model: string | null;
  evaluatedAt: string;
  intents: number;
  passed: number;
  taskSuccessRate: number;
  constraintViolations: number;
  averageToolCalls: number;
  averageTurnLatencyMs: number;
  totalTokens: number;
  totalCostUsd: number | null;
}

export function loadDataset() {
  const read = <T>(file: string): T =>
    JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../../dataset/twiggy_genie_v1", file), "utf8")
    ) as T;
  return {
    intents: read<Intent[]>("intents.json"),
    restaurants: read<CatalogRestaurant[]>("restaurants.json"),
    dishes: read<CatalogDish[]>("dishes.json")
  };
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export function summarize(results: CaseResult[]): EvalSummary {
  const sum = (pick: (result: CaseResult) => number): number =>
    results.reduce((total, result) => total + pick(result), 0);
  const count = Math.max(1, results.length);
  const passed = results.filter((result) => result.passed).length;
  return {
    model: results.find((result) => result.model)?.model ?? null,
    evaluatedAt: new Date().toISOString(),
    intents: results.length,
    passed,
    taskSuccessRate: Number(((passed / count) * 100).toFixed(1)),
    constraintViolations: sum((result) => result.violations.length),
    averageToolCalls: Number((sum((result) => result.toolCalls) / count).toFixed(2)),
    averageTurnLatencyMs: Math.round(
      sum((result) => result.latencyMs) / Math.max(1, sum((result) => result.turns))
    ),
    totalTokens: sum((result) => result.tokens),
    totalCostUsd: results.some((result) => result.costUsd === null)
      ? null
      : Number(sum((result) => result.costUsd ?? 0).toFixed(5))
  };
}

export async function runCases(
  intents: Intent[],
  options: { concurrency: number; onResult?: (result: CaseResult) => void }
): Promise<CaseResult[]> {
  const { restaurants, dishes } = loadDataset();
  const db = await createDbExecutor("file::memory:");
  await seedDatabase(db, { seedDemoUser: false });
  const instance = createTwiggyApp({ db, stageSeconds: 3600, chatLimitPerMinute: Infinity });
  const server = instance.app.listen(0);
  const { port } = server.address() as AddressInfo;
  instance.setPort(port);
  const baseUrl = `http://127.0.0.1:${port}`;

  const post = (path: string, body: unknown, token?: string): Promise<Response> =>
    fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body)
    });

  const attempt = async (intent: Intent): Promise<CaseResult> => {
    const created = await post("/api/eval/token", { budget: 500, ...intent.profile });
    if (!created.ok) {
      throw new Error(`Could not create a test user for intent ${intent.id}`);
    }
    const { token, profile } = (await created.json()) as { token: string; profile: UserProfile };
    const available = findDishesFor(intent, profile, restaurants, dishes);
    const turns: TurnRecord[] = [];
    const messages: Array<{ role: "user" | "assistant"; content: string }> = [];
    const totals = { latencyMs: 0, tokens: 0, costUsd: 0 as number | null, model: null as string | null };

    const say = async (text: string): Promise<TurnRecord> => {
      messages.push({ role: "user", content: text });
      const res = await post("/api/agent/chat", { messages }, token);
      const events = (await res.text())
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as ChatEvent);
      const finish = events.find((event) => event.type === "finish");
      const error = events.find((event) => event.type === "error")?.message;
      const reply = finish?.text ?? "";
      if (reply) {
        messages.push({ role: "assistant", content: reply });
      }
      totals.latencyMs += finish?.latencyMs ?? 0;
      totals.tokens += finish?.usage?.totalTokens ?? 0;
      const cost = finish?.usage?.estimatedCostUsd ?? null;
      totals.costUsd = totals.costUsd === null || cost === null ? null : totals.costUsd + cost;
      totals.model ??= finish?.usage ? `${finish.usage.provider}/${finish.usage.modelId}` : null;
      const turn: TurnRecord = {
        user: text,
        reply,
        error: finish ? null : (error ?? `HTTP ${res.status}`),
        tools: events.flatMap(({ trace }) =>
          trace ? [{ name: trace.toolName, isError: trace.isError, result: trace.result }] : []
        ),
        cart: await instance.store.getCartView(profile.id),
        orders: await instance.store.listOrders(profile.id)
      };
      turns.push(turn);
      return turn;
    };

    let turn = await say(intent.text);
    if (!turn.error && !intent.expect.asks_clarifying_question) {
      if (!previewOf(turn) && available.length > 0 && !intent.expect.refuse_or_alternative) {
        turn = await say(FOLLOW_UP);
      }
      if (!turn.error && previewOf(turn)) {
        turn = await say("yes");
        if (!turn.error && turn.orders.length === 0 && turn.cart.totalAmount > 2000) {
          await say("yes");
        }
      }
    }

    const { violations, failures } = gradeRun(intent, profile, turns, available);
    return {
      id: intent.id,
      city: profile.city,
      text: intent.text,
      available: available.length > 0,
      passed: violations.length === 0 && failures.length === 0,
      violations,
      failures,
      turns: turns.length,
      toolCalls: turns.reduce((total, { tools }) => total + tools.length, 0),
      ...totals,
      transcript: turns.map(({ user, reply, tools }) => ({
        user,
        genie: reply,
        tools: tools.map((tool) => (tool.isError ? `${tool.name} (refused)` : tool.name))
      }))
    };
  };

  const runCase = async (intent: Intent): Promise<CaseResult> => {
    for (let retry = 0; ; retry++) {
      const result = await attempt(intent);
      const modelBusy = result.failures.some((failure) => /rate-limited|model is busy/.test(failure));
      if (!modelBusy || retry === RATE_LIMIT_RETRIES) {
        return result;
      }
      await wait(15_000 * 2 ** retry);
    }
  };

  const results: CaseResult[] = [];
  const queue = intents.map((intent, index) => ({ intent, index }));
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const result = await runCase(next.intent);
      results[next.index] = result;
      options.onResult?.(result);
    }
  };

  try {
    await Promise.all(Array.from({ length: options.concurrency }, worker));
    return results;
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    await db.close();
  }
}
