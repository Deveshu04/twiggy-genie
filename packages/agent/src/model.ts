import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

export const LLM_PROVIDERS = ["gemini", "groq", "openrouter", "openai", "custom"] as const;
export type LlmProviderName = (typeof LLM_PROVIDERS)[number];

export interface ResolvedModel {
  provider: LlmProviderName;
  modelId: string;
  model: LanguageModel;
}

const DEFAULT_MODELS: Record<Exclude<LlmProviderName, "custom">, string> = {
  gemini: "gemini-3.5-flash-lite",
  groq: "openai/gpt-oss-120b",
  openrouter: "google/gemini-3.5-flash-lite",
  openai: "gpt-4o-mini"
};

const BASE_URLS: Record<"groq" | "openrouter" | "openai", string> = {
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
  openai: "https://api.openai.com/v1"
};

const USD_PER_MILLION_TOKENS: Record<string, { input: number; output: number }> = {
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.6-flash": { input: 1.5, output: 7.5 },
  "gemini-3.8-flash": { input: 1.5, output: 7.5 },
  "openai/gpt-oss-120b": { input: 0.15, output: 0.6 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 }
};

function readEnv(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export function estimateLlmCostUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number
): number | null {
  const envInput = Number(readEnv("LLM_INPUT_USD_PER_M") ?? Number.NaN);
  const envOutput = Number(readEnv("LLM_OUTPUT_USD_PER_M") ?? Number.NaN);
  const price =
    Number.isFinite(envInput) && Number.isFinite(envOutput)
      ? { input: envInput, output: envOutput }
      : (USD_PER_MILLION_TOKENS[modelId] ?? USD_PER_MILLION_TOKENS[modelId.replace(/^google\//, "")]);
  return price ? (inputTokens * price.input + outputTokens * price.output) / 1_000_000 : null;
}

function isConfigured(provider: LlmProviderName): boolean {
  return provider === "custom"
    ? Boolean(readEnv("LLM_BASE_URL") && readEnv("LLM_MODEL"))
    : Boolean(readEnv(`${provider.toUpperCase()}_API_KEY`));
}

export function resolveConfiguredProvider(): LlmProviderName | null {
  const requested = readEnv("LLM_PROVIDER")?.toLowerCase();
  const preferred = LLM_PROVIDERS.find((provider) => provider === requested);
  if (preferred && isConfigured(preferred)) {
    return preferred;
  }
  return LLM_PROVIDERS.find(isConfigured) ?? null;
}

export function resolveLanguageModel(requested?: LlmProviderName): ResolvedModel {
  const provider = requested ?? resolveConfiguredProvider();
  if (!provider || !isConfigured(provider)) {
    throw new Error(
      "LLM_NOT_CONFIGURED: Genie has no language model yet. Add an API key to .env and restart the server."
    );
  }

  if (provider === "custom") {
    const modelId = readEnv("LLM_MODEL") ?? "";
    const apiKey = readEnv("LLM_API_KEY");
    const custom = createOpenAICompatible({
      name: "custom",
      baseURL: readEnv("LLM_BASE_URL") ?? "",
      includeUsage: true,
      ...(apiKey ? { apiKey } : {})
    });
    return { provider, modelId, model: custom.chatModel(modelId) };
  }

  const envPrefix = provider.toUpperCase();
  const apiKey = readEnv(`${envPrefix}_API_KEY`) ?? "";
  const modelId = readEnv(`${envPrefix}_MODEL`) ?? DEFAULT_MODELS[provider];
  if (provider === "gemini") {
    return { provider, modelId, model: createGoogleGenerativeAI({ apiKey })(modelId) };
  }
  const compatible = createOpenAICompatible({
    name: provider,
    baseURL: BASE_URLS[provider],
    apiKey,
    includeUsage: true
  });
  return { provider, modelId, model: compatible.chatModel(modelId) };
}
