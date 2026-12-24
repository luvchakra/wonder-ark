import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test-support/fake-supabase";

const { createClient, getPlatformAiCredential } = vi.hoisted(() => ({ createClient: vi.fn(), getPlatformAiCredential: vi.fn() }));
vi.mock("../db/server", () => ({ createClient }));
vi.mock("../crypto/api-key", () => ({ decryptApiKey: () => "sk-own" }));
vi.mock("./platform-credential", () => ({ getPlatformAiCredential }));
vi.mock("./feature-kill-switch", () => ({ isAiOperationDisabled: async () => false, AI_FEATURE_DISABLED_MESSAGE: "off" }));
vi.mock("./provider-factory", () => ({ createLanguageModel: (provider: string, key: string, id: string) => ({ provider, key, id }) }));

const { resolveBusinessAiModel } = await import("./business-router");

function ownKey(row: unknown) {
  createClient.mockResolvedValue(
    createFakeSupabase({
      query: (call) => ({ data: call.table === "businesses" ? { account_id: "acc" } : row, error: null }),
    }),
  );
}

/** PLATFORM-P0-09.3: routing decides the platform's key only. */
describe("resolveBusinessAiModel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getPlatformAiCredential.mockResolvedValue({ provider: "google", apiKey: "sk-platform", source: "platform_admin", model: null });
  });

  it("uses the provider the platform's routing picks for the feature", async () => {
    ownKey(null);
    const resolved = await resolveBusinessAiModel("biz", "summarize_customer");
    expect(getPlatformAiCredential).toHaveBeenCalledWith("summarize_customer");
    expect(resolved).toMatchObject({ provider: "google", modelId: "gemini-flash-latest", credentialSource: "platform" });
    expect(resolved.model).toMatchObject({ key: "sk-platform" });
  });

  it("uses the routed default model when there is one", async () => {
    ownKey(null);
    getPlatformAiCredential.mockResolvedValue({ provider: "openai", apiKey: "k", source: "platform_admin", model: "gpt-5.4-mini" });
    expect(await resolveBusinessAiModel("biz", "summarize_customer")).toMatchObject({ modelId: "gpt-5.4-mini" });
  });

  it("never overrides a business's own key", async () => {
    ownKey({ provider: "anthropic", encrypted_api_key: "cipher" });
    expect(await resolveBusinessAiModel("biz", "summarize_customer")).toMatchObject({ provider: "anthropic", credentialSource: "byok" });
    expect(getPlatformAiCredential).not.toHaveBeenCalled();
  });
});
