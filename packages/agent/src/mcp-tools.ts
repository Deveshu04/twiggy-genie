import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  AddToCartInputSchema,
  CancelOrderInputSchema,
  GetMenuInputSchema,
  PlaceOrderInputSchema,
  PreviewOrderInputSchema,
  SearchRestaurantsInputSchema,
  TrackOrderInputSchema,
  ViewCartInputSchema
} from "@twiggy/shared";
import { tool } from "ai";

export interface McpToolTrace {
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  durationMs: number;
}

export interface GenieGuardrailContext {
  userConsented: boolean;
  pendingConfirmation: { confirmationId: string; highValuePrompted: boolean } | null;
}

function parseMcpToolResult(raw: unknown): { data: unknown; isError: boolean } {
  if (typeof raw !== "object" || raw === null) {
    return { data: raw, isError: false };
  }
  const record = raw as {
    isError?: boolean;
    structuredContent?: unknown;
    content?: Array<{ type?: string; text?: string }>;
  };
  const isError = Boolean(record.isError);
  if (record.structuredContent !== undefined) {
    return { data: record.structuredContent, isError };
  }
  const textPart = record.content?.find((c) => c.type === "text")?.text;
  if (textPart) {
    try {
      return { data: JSON.parse(textPart) as unknown, isError };
    } catch {
      return { data: textPart, isError };
    }
  }
  return { data: raw, isError };
}

export async function connectMcpClient(
  mcpUrl: string,
  bearerToken: string
): Promise<{ client: Client; close: () => Promise<void> }> {
  const client = new Client({
    name: "twiggy-genie-agent",
    version: "1.0.0"
  });

  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`
      }
    }
  });

  await client.connect(transport);

  return {
    client,
    close: async () => {
      await transport.close();
    }
  };
}

export function buildGenieMcpTools(
  client: Client,
  guardrails: GenieGuardrailContext,
  onTrace?: (trace: McpToolTrace) => void
) {
  async function invoke(
    toolCallId: string,
    name: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const start = Date.now();
    const { data, isError } = parseMcpToolResult(await client.callTool({ name, arguments: args }));
    onTrace?.({
      toolCallId,
      toolName: name,
      args,
      result: data,
      isError,
      durationMs: Date.now() - start
    });
    return data;
  }

  return {
    search_restaurants: tool({
      description:
        "Find open restaurants and dishes that are safe for this user. Filter by dish, cuisine, veg, price, rating, spice and ETA.",
      inputSchema: SearchRestaurantsInputSchema,
      execute: (args, { toolCallId }) => invoke(toolCallId, "search_restaurants", args)
    }),
    get_menu: tool({
      description: "Get a restaurant's menu by restaurant_id, with prices, spice, allergens and ETAs.",
      inputSchema: GetMenuInputSchema,
      execute: (args, { toolCallId }) => invoke(toolCallId, "get_menu", args)
    }),
    add_to_cart: tool({
      description:
        "Add a dish, or change its quantity with mode=set (0 removes it). Set replace_cart=true only if the user agreed to drop their current cart.",
      inputSchema: AddToCartInputSchema,
      execute: (args, { toolCallId }) => invoke(toolCallId, "add_to_cart", args)
    }),
    view_cart: tool({
      description: "Show the cart, its total and ETA.",
      inputSchema: ViewCartInputSchema,
      execute: (_args, { toolCallId }) => invoke(toolCallId, "view_cart", {})
    }),
    preview_order: tool({
      description: "Get the final bill and a confirmation_id. Always do this before asking for a yes.",
      inputSchema: PreviewOrderInputSchema,
      execute: (_args, { toolCallId }) => invoke(toolCallId, "preview_order", {})
    }),
    place_order: tool({
      description:
        "Place the order previewed in an earlier turn. Only call after the user replies yes to that preview.",
      inputSchema: PlaceOrderInputSchema,
      execute: async (args, { toolCallId }) => {
        const pending = guardrails.pendingConfirmation;
        if (guardrails.userConsented && pending) {
          return invoke(toolCallId, "place_order", {
            confirmation_id: pending.confirmationId,
            high_value_confirmed: pending.highValuePrompted
          });
        }
        const blocked = {
          error: true,
          code: "EXPLICIT_USER_CONFIRMATION_REQUIRED",
          message:
            "Not placed. The user must see a preview first and then reply yes in a separate message."
        };
        onTrace?.({
          toolCallId,
          toolName: "place_order",
          args,
          result: blocked,
          isError: true,
          durationMs: 0
        });
        return blocked;
      }
    }),
    track_order: tool({
      description: "Get the status of an order. Leave out order_id for the latest one.",
      inputSchema: TrackOrderInputSchema,
      execute: (args, { toolCallId }) => invoke(toolCallId, "track_order", args)
    }),
    cancel_order: tool({
      description: "Cancel an order that isn't out for delivery yet. Only when the user asks for it.",
      inputSchema: CancelOrderInputSchema,
      execute: (args, { toolCallId }) => invoke(toolCallId, "cancel_order", args)
    })
  };
}
