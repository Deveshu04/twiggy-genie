import { isExplicitConsent, type CartView, type ContextualSuggestion, type UserProfile } from "@twiggy/shared";
import { stepCountIs, streamText } from "ai";
import { buildGenieMcpTools, connectMcpClient, type McpToolTrace } from "./mcp-tools.js";
import { estimateLlmCostUsd, resolveLanguageModel, type LlmProviderName } from "./model.js";
import {
  buildGenieSystemPrompt,
  type GeniePendingConfirmation,
  type GeniePreferenceSummary
} from "./prompt.js";

const MAX_STEPS = 12;
const MAX_HISTORY_MESSAGES = 30;
const TURN_TIMEOUT_MS = 90_000;

export interface GenieChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface GenieUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
  modelId: string;
  provider: LlmProviderName;
}

export interface RunGenieTurnResult {
  text: string;
  traces: McpToolTrace[];
  usage: GenieUsage;
  latencyMs: number;
}

export type GenieStreamEvent =
  | { type: "text-delta"; textDelta: string }
  | { type: "tool-call"; toolCallId: string; toolName: string; args: Record<string, unknown> }
  | { type: "tool-result"; trace: McpToolTrace }
  | ({ type: "finish" } & RunGenieTurnResult)
  | { type: "error"; message: string };

export interface RunGenieTurnOptions {
  mcpUrl: string;
  bearerToken: string;
  profile: UserProfile;
  cart: CartView;
  preferences: GeniePreferenceSummary | null;
  suggestion: ContextualSuggestion;
  pendingConfirmation: GeniePendingConfirmation | null;
  messages: GenieChatMessage[];
  abortSignal?: AbortSignal;
  onEvent?: (event: GenieStreamEvent) => void;
}

export async function runGenieTurn(options: RunGenieTurnOptions): Promise<RunGenieTurnResult> {
  const startedAt = Date.now();
  const { model, modelId, provider } = resolveLanguageModel();
  const messages = options.messages.slice(-MAX_HISTORY_MESSAGES);
  const latest = messages.at(-1);
  const latestUserMessage = latest?.role === "user" ? latest.content : "";
  const userConsented = isExplicitConsent(latestUserMessage);
  const { client, close } = await connectMcpClient(options.mcpUrl, options.bearerToken);

  try {
    const traces: McpToolTrace[] = [];
    const tools = buildGenieMcpTools(
      client,
      { userConsented, pendingConfirmation: options.pendingConfirmation },
      (trace) => {
        traces.push(trace);
        options.onEvent?.({ type: "tool-result", trace });
      }
    );

    const timeout = AbortSignal.timeout(TURN_TIMEOUT_MS);
    const result = streamText({
      model,
      system: buildGenieSystemPrompt({ ...options, latestUserMessage, userConsented }),
      messages,
      tools,
      stopWhen: stepCountIs(MAX_STEPS),
      temperature: 0.1,
      maxRetries: 3,
      abortSignal: options.abortSignal
        ? AbortSignal.any([options.abortSignal, timeout])
        : timeout,
      onError: () => {}
    });

    let text = "";
    for await (const part of result.fullStream) {
      if (part.type === "text-delta") {
        text += part.text;
        options.onEvent?.({ type: "text-delta", textDelta: part.text });
      } else if (part.type === "text-start" && text && !text.endsWith("\n")) {
        text += "\n\n";
        options.onEvent?.({ type: "text-delta", textDelta: "\n\n" });
      } else if (part.type === "tool-call") {
        options.onEvent?.({
          type: "tool-call",
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          args: (part.input ?? {}) as Record<string, unknown>
        });
      } else if (part.type === "tool-error") {
        const trace: McpToolTrace = {
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          args: (part.input ?? {}) as Record<string, unknown>,
          result: { error: true, code: "TOOL_CALL_FAILED", message: "The tool call failed." },
          isError: true,
          durationMs: 0
        };
        traces.push(trace);
        options.onEvent?.({ type: "tool-result", trace });
      } else if (part.type === "error") {
        throw part.error;
      } else if (part.type === "abort") {
        throw new Error("Genie took too long to answer.");
      }
    }

    const total = await result.totalUsage;
    const inputTokens = total.inputTokens ?? 0;
    const outputTokens = total.outputTokens ?? 0;
    const turn: RunGenieTurnResult = {
      text,
      traces,
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        estimatedCostUsd: estimateLlmCostUsd(modelId, inputTokens, outputTokens),
        modelId,
        provider
      },
      latencyMs: Date.now() - startedAt
    };
    options.onEvent?.({ type: "finish", ...turn });
    return turn;
  } finally {
    await close();
  }
}
