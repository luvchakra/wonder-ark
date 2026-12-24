// BYOK internal model registry (docs/byok-ai-requirements.md §4). The only place in the
// codebase that knows concrete provider model IDs -- every AI operation asks for a
// provider + quality tier and gets a model ID back, so a model upgrade is a one-line
// change here rather than a hunt through every lib/ai/*.ts file.
export type AiProvider = "openai" | "anthropic" | "google";
export type AiQualityTier = "fast" | "balanced" | "reasoning";

const MODEL_REGISTRY: Record<AiProvider, Record<AiQualityTier, string>> = {
  // Matches lib/ai/client.ts's existing AI_MODELS -- Anthropic was the sole provider
  // before BYOK, so its tiers were already chosen there.
  anthropic: {
    fast: "claude-haiku-4-5",
    balanced: "claude-sonnet-5",
    reasoning: "claude-opus-5",
  },
  // "reasoning" matches "balanced" rather than gpt-5.4-pro: OpenAI serves pro on the
  // Responses API only and doesn't list structured output for it, so every reasoning call
  // that isn't a web search failed, and it costs 12 times as much per token.
  openai: {
    fast: "gpt-5.4-mini",
    balanced: "gpt-5.4",
    reasoning: "gpt-5.4",
  },
  // Google's "-latest" aliases track its current recommended model per tier without
  // needing a code change when Google ships a new generation. "reasoning" intentionally
  // matches "balanced" here rather than pointing at "gemini-pro-latest": Google's free
  // API tier grants zero quota to Pro models (generate_content_free_tier_requests,
  // limit: 0) while Flash models do get free quota, so a free-tier BYOK key would fail
  // every research/discovery/strategy call outright if reasoning resolved to Pro. A
  // Google account with Cloud billing enabled would have quota for Pro, but that isn't
  // knowable from the API key alone, so this defaults to what actually works.
  google: {
    fast: "gemini-flash-lite-latest",
    balanced: "gemini-flash-latest",
    reasoning: "gemini-flash-latest",
  },
};

export function resolveModelId(provider: AiProvider, tier: AiQualityTier): string {
  return MODEL_REGISTRY[provider][tier];
}

/** The models a superadmin can pick as the platform default for a provider: the ones this
 * build knows and has a price for, so a typo can't stop every AI call. */
export function listProviderModels(provider: AiProvider): string[] {
  return [...new Set(Object.values(MODEL_REGISTRY[provider]))];
}

/** Haiku 4.5 rejects the web search tool version provider-factory.ts uses. */
const MODELS_WITHOUT_WEB_SEARCH = new Set(["claude-haiku-4-5"]);

export function modelSupportsWebSearch(modelId: string): boolean {
  return !MODELS_WITHOUT_WEB_SEARCH.has(modelId);
}
