import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createDbExecutor, seedDatabase, type DbExecutor } from "@twiggy/db";
import { createTwiggyApp, type TwiggyAppInstance } from "@twiggy/server/app";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface TestProfile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget: number;
}

export type Payload = Record<string, unknown>;

export interface TestUser {
  token: string;
  userId: string;
  api: (method: string, path: string, body?: unknown) => Promise<{ status: number; data: Payload }>;
  call: (name: string, args?: Payload) => Promise<{ isError: boolean; data: Payload }>;
}

export interface TestServer {
  db: DbExecutor;
  instance: TwiggyAppInstance;
  baseUrl: string;
  user: (profile?: Partial<TestProfile>) => Promise<TestUser>;
  stop: () => Promise<void>;
}

export async function startTestServer(): Promise<TestServer> {
  const db = await createDbExecutor(process.env.TEST_DATABASE_URL || "file::memory:");
  await seedDatabase(db);
  const instance = createTwiggyApp({ db, stageSeconds: 3600 });
  const server = instance.app.listen(0);
  const { port } = server.address() as AddressInfo;
  instance.setPort(port);
  const baseUrl = `http://127.0.0.1:${port}`;
  const clients: Client[] = [];

  return {
    db,
    instance,
    baseUrl,
    user: async (profile = {}) => {
      const res = await fetch(`${baseUrl}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet: "veg",
          allergens: [],
          city: "Bengaluru",
          budget: 500,
          ...profile
        })
      });
      const { token, user_id: userId } = (await res.json()) as { token: string; user_id: string };
      const headers = { Authorization: `Bearer ${token}` };
      const client = new Client({ name: "twiggy-tests", version: "1.0.0" });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), { requestInit: { headers } })
      );
      clients.push(client);

      return {
        token,
        userId,
        api: async (method, path, body) => {
          const response = await fetch(`${baseUrl}${path}`, {
            method,
            headers: { ...headers, "Content-Type": "application/json" },
            ...(body !== undefined ? { body: JSON.stringify(body) } : {})
          });
          return { status: response.status, data: (await response.json()) as Payload };
        },
        call: async (name, args = {}) => {
          const raw = (await client.callTool({ name, arguments: args })) as {
            isError?: boolean;
            structuredContent?: Payload;
            content?: Array<{ text?: string }>;
          };
          const text = raw.content?.[0]?.text ?? "{}";
          let data = raw.structuredContent;
          if (!data) {
            try {
              data = JSON.parse(text) as Payload;
            } catch {
              data = { message: text };
            }
          }
          return { isError: Boolean(raw.isError), data };
        }
      };
    },
    stop: async () => {
      await Promise.all(clients.map((client) => client.close()));
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await db.close();
    }
  };
}

export type ModelStep = { text: string } | { fail: string } | { tool: string; args?: Payload };

export interface StubModel {
  prompts: string[];
  stop: () => void;
}

export function startStubModel(nextStep: (prompt: string) => ModelStep): StubModel {
  const prompts: string[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      prompts.push(body);
      const step = nextStep(body);
      if ("fail" in step) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: step.fail } }));
        return;
      }
      const delta =
        "text" in step
          ? { content: step.text }
          : {
              tool_calls: [
                {
                  index: 0,
                  id: `call_${prompts.length}`,
                  type: "function",
                  function: { name: step.tool, arguments: JSON.stringify(step.args ?? {}) }
                }
              ]
            };
      const chunk = (choice: Payload): string =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, ...choice }] })}\n\n`;
      res.setHeader("Content-Type", "text/event-stream");
      res.write(chunk({ delta: { role: "assistant", ...delta }, finish_reason: null }));
      res.write(chunk({ delta: {}, finish_reason: "text" in step ? "stop" : "tool_calls" }));
      res.end("data: [DONE]\n\n");
    });
  }).listen(0);
  process.env.LLM_PROVIDER = "custom";
  process.env.LLM_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  process.env.LLM_MODEL = "scripted";
  return {
    prompts,
    stop: () => {
      server.closeAllConnections();
      server.close();
    }
  };
}
