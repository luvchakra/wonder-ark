import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase } from "../test-support/fake-supabase";
import type { PlatformAiRoutingPolicy, PlatformKeyRow } from "./platform-credential";

const { createAdminClient } = vi.hoisted(() => ({ createAdminClient: vi.fn() }));
vi.mock("../db/admin", () => ({ createAdminClient }));
vi.mock("../crypto/api-key", () => ({ decryptApiKey: (value: string) => `plain:${value}` }));

const { choosePlatformRoute, describePlatformAiRoute, getPlatformAiCredential, routedModel, selectPlatformKey } =
  await import("./platform-credential");

const row = (provider: PlatformKeyRow["provider"], enabled = true, key = `key-${provider}`): PlatformKeyRow => ({
  provider,
  encrypted_api_key: key,
  enabled,
});

describe("choosing the platform's key", () => {
  it("uses the only enabled key there is", () => {
    expect(selectPlatformKey([row("openai")])?.provider).toBe("openai");
  });

  // `enabled` is the switch a superadmin flips to take a provider out of service.
  // Honouring its key anyway would make that switch a lie.
  it("never uses a disabled provider, however good its key", () => {
    expect(selectPlatformKey([row("anthropic", false)])).toBeNull();
  });

  it("skips a disabled provider in favour of an enabled one", () => {
    expect(selectPlatformKey([row("anthropic", false), row("openai", true)])?.provider).toBe("openai");
  });

  // An AI call that picks a different provider run to run is impossible to reason about,
  // and ai_runs caching keyed on the model would thrash.
  it("is deterministic when several are enabled", () => {
    const rows = [row("google"), row("openai"), row("anthropic")];
    expect(selectPlatformKey(rows)?.provider).toBe("anthropic");
    expect(selectPlatformKey([...rows].reverse())?.provider).toBe("anthropic");
  });

  it("falls to openai when anthropic isn't configured", () => {
    expect(selectPlatformKey([row("google"), row("openai")])?.provider).toBe("openai");
  });

  it("reports nothing when nothing is configured", () => {
    expect(selectPlatformKey([])).toBeNull();
  });

  it("ignores a row with an empty key rather than returning an unusable credential", () => {
    expect(selectPlatformKey([row("anthropic", true, "")])).toBeNull();
    expect(selectPlatformKey([row("anthropic", true, ""), row("openai")])?.provider).toBe("openai");
  });

  // A configured, enabled key for a provider this build doesn't rank is still better than
  // behaving as though nothing were configured.
  it("still uses an enabled provider it doesn't rank", () => {
    const exotic = { provider: "mistral", encrypted_api_key: "k", enabled: true } as unknown as PlatformKeyRow;
    expect(selectPlatformKey([exotic])?.provider).toBe("mistral" as PlatformKeyRow["provider"]);
  });
});

const policy = (over: Partial<PlatformAiRoutingPolicy> = {}): PlatformAiRoutingPolicy => ({
  default_provider: null,
  default_model: null,
  module_overrides: {},
  fallback_provider: null,
  ...over,
});

describe("following the AI routing policy (PLATFORM-P0-09.3)", () => {
  const all = [row("anthropic"), row("openai"), row("google")];
  const full = policy({ default_provider: "openai", module_overrides: { crm: "google" }, fallback_provider: "anthropic" });
  const provider = (...args: Parameters<typeof choosePlatformRoute>) => choosePlatformRoute(...args)?.provider;

  it("changes nothing while the policy is empty", () => {
    expect(provider(all, false, policy(), "crm")).toBe("anthropic");
    expect(provider(all, false, null, "crm")).toBe("anthropic");
    expect(choosePlatformRoute([], true, policy(), "crm")).toMatchObject({ provider: "anthropic", source: "environment" });
  });

  it("uses the module's own provider, and the default everywhere else", () => {
    expect(provider(all, false, full, "crm")).toBe("google");
    expect(provider(all, false, full, "discovery")).toBe("openai");
    expect(provider(all, false, full, null)).toBe("openai");
  });

  it("passes over a provider that is off or has no key: module, default, fallback", () => {
    expect(provider([row("google", false), row("openai"), row("anthropic")], false, full, "crm")).toBe("openai");
    expect(provider([row("anthropic")], false, full, "crm")).toBe("anthropic");
    expect(provider([row("openai"), row("google")], false, policy({ default_provider: "anthropic", fallback_provider: "google" }), null)).toBe("google");
  });

  it("still works when nothing the policy names is usable", () => {
    expect(provider([row("openai")], false, policy({ default_provider: "google" }), "crm")).toBe("openai");
    expect(provider([], false, full, "crm")).toBeUndefined();
  });

  it("counts the deployment's key as Anthropic's, unless Anthropic was switched off", () => {
    const wantsAnthropic = policy({ default_provider: "anthropic", fallback_provider: "openai" });
    expect(choosePlatformRoute([row("openai")], true, wantsAnthropic, null)).toMatchObject({ provider: "anthropic", source: "environment" });
    expect(provider([row("anthropic", false), row("openai")], true, wantsAnthropic, null)).toBe("openai");
  });

  it("applies the default model only on the default provider, and only if it is one of its models", () => {
    const p = policy({ default_provider: "anthropic", default_model: "claude-sonnet-5" });
    expect(routedModel(p, "anthropic", true)).toBe("claude-sonnet-5");
    expect(routedModel(p, "google", false)).toBeNull();
    expect(routedModel({ ...p, default_model: "claude-typo" }, "anthropic", false)).toBeNull();
    expect(routedModel(policy(), "anthropic", false)).toBeNull();
  });

  it("keeps a feature's own model for web research when the default model can't search", () => {
    const p = policy({ default_provider: "anthropic", default_model: "claude-haiku-4-5" });
    expect(routedModel(p, "anthropic", false)).toBe("claude-haiku-4-5");
    expect(routedModel(p, "anthropic", true)).toBeNull();
  });
});

describe("getPlatformAiCredential", () => {
  function database(tables: Record<string, { data: unknown; error: unknown }>) {
    createAdminClient.mockReturnValue(createFakeSupabase({ query: (call) => tables[call.table]! }));
  }
  const keys = { data: [{ provider: "openai", encrypted_api_key: "o" }, { provider: "google", encrypted_api_key: "g" }], error: null };
  const providers = { data: [{ provider: "openai", enabled: true }, { provider: "google", enabled: true }], error: null };
  const routing = {
    data: policy({ default_provider: "openai", default_model: "gpt-5.4-mini", module_overrides: { crm: "google" } }),
    error: null,
  };

  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("PLATFORM_AI_API_KEY", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("gives each feature its module's provider, key and model", async () => {
    database({ ai_provider_keys: keys, ai_providers: providers, ai_provider_routing: routing });
    expect(await getPlatformAiCredential("summarize_customer")).toEqual({ provider: "google", apiKey: "plain:g", source: "platform_admin", model: null });
    expect(await getPlatformAiCredential("chat")).toEqual({ provider: "openai", apiKey: "plain:o", source: "platform_admin", model: "gpt-5.4-mini" });
    expect(await getPlatformAiCredential("answer_help_question")).toMatchObject({ provider: "openai" });
    expect(await describePlatformAiRoute("crm")).toEqual({ provider: "google", model: null });
  });

  it("keeps the stored keys working when only the policy can't be read", async () => {
    database({ ai_provider_keys: keys, ai_providers: providers, ai_provider_routing: { data: null, error: { message: "boom" } } });
    expect(await getPlatformAiCredential("summarize_customer")).toMatchObject({ provider: "openai", model: null });
  });

  it("falls back to the deployment's key when the keys can't be read", async () => {
    const down = { data: null, error: { message: "boom" } };
    database({ ai_provider_keys: down, ai_providers: down, ai_provider_routing: down });
    expect(await getPlatformAiCredential("chat")).toBeNull();
    vi.stubEnv("PLATFORM_AI_API_KEY", "sk-env");
    expect(await getPlatformAiCredential("chat")).toEqual({ provider: "anthropic", apiKey: "sk-env", source: "environment", model: null });
  });
});
