import { generateObject } from "ai";
import { z } from "zod";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import { createClient } from "../../db/server";
import { LAUNCH_POSTS_PROMPT_VERSION, launchPostsPrompt } from "../../prompts/marketing/launch_posts_v2";
import { hashInput } from "../ai/hash";
import { resolveAiModel, toAiProviderError } from "../ai/router";
import { recordAiRun } from "../ai/usage";
import { refuseDraft } from "../channels/drafts";
import { idealUserContent, readIdealUser } from "../icp/audience";
import type { IcpProfile } from "../icp/types";
import { createContent } from "../marketing/mutations";
import type { Product } from "../tenancy/types";
import { assertWithinUsageLimit } from "../usage/limits";
import { POST_PLATFORMS, POST_PLATFORM_LABEL, type PostPlatform } from "./people-stage";

/**
 * DISC-LAUNCH-P0-02.2: the posts a consumer business shares itself. One AI call writes all
 * three; each is kept as marketing content (the same drafts Marketing lists and edits), its
 * first version marked 'ai_generated'. WonderArk never posts them.
 */
const OPERATION = "generate_outreach_message";

const PostsSchema = z.object({
  whatsapp: z.string().min(1).max(2_000),
  instagram: z.string().min(1).max(2_000),
  facebook: z.string().min(1).max(2_000),
});

export type LaunchPost = { id: string; platform: PostPlatform; body: string; edited: boolean };

const isPlatform = (value: unknown): value is PostPlatform => (POST_PLATFORMS as readonly unknown[]).includes(value);

/** The newest post written for each platform, as it reads now. Under the member's session. */
export async function listLaunchPosts(businessId: string, offeringId: string): Promise<LaunchPost[]> {
  const supabase = await createClient();
  const { data: contents, error } = await supabase
    .from("marketing_content")
    .select("id, body")
    .eq("business_id", businessId)
    .eq("offering_id", offeringId)
    .eq("content_type", "social")
    .is("prospect_id", null)
    .neq("status", "archived")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  if (!contents || contents.length === 0) return [];
  const { data: versions, error: versionError } = await supabase
    .from("marketing_content_versions")
    .select("content_id, version_number, source_refs")
    .eq("business_id", businessId)
    .in("content_id", contents.map((row) => row.id));
  if (versionError) throw versionError;
  const found = new Map<PostPlatform, LaunchPost>();
  for (const content of contents) {
    const own = (versions ?? []).filter((version) => version.content_id === content.id);
    const platform = (own.find((version) => version.version_number === 1)?.source_refs as { launch_post?: unknown } | null)?.launch_post;
    if (!isPlatform(platform) || found.has(platform) || !content.body) continue;
    found.set(platform, { id: content.id as string, platform, body: content.body as string, edited: own.length > 1 });
  }
  return POST_PLATFORMS.flatMap((platform) => found.get(platform) ?? []);
}

/** Writes and stores the three posts. A post code refuses is left out; with none left, says why. */
export async function writeLaunchPosts(input: { product: Product; workspaceId: string; businessName: string; icp: IcpProfile; signupLine: string | null }): Promise<number> {
  const { product, workspaceId, icp } = input;
  // Before any AI credit is spent: storing them needs it.
  await requirePermission(product.business_id, "marketing.manage");
  await assertWithinUsageLimit(workspaceId);

  const prompt = launchPostsPrompt({
    businessName: input.businessName,
    offeringName: product.name,
    offeringProfile: product.product_profile,
    idealUser: idealUserContent(readIdealUser(icp.audience)),
    signupLine: input.signupLine,
  });
  const { accountId, provider, modelId, model } = await resolveAiModel(workspaceId, OPERATION);
  const inputHash = hashInput({ prompt, version: LAUNCH_POSTS_PROMPT_VERSION, model: modelId });
  const run = { workspaceId, operation: OPERATION, model: modelId, promptVersion: LAUNCH_POSTS_PROMPT_VERSION, inputHash, accountId, provider } as const;
  const startedAt = Date.now();
  let posts: z.infer<typeof PostsSchema>;
  try {
    const response = await generateObject({ model, schema: PostsSchema, prompt });
    posts = response.object;
    await recordAiRun({ ...run, inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens, status: "succeeded", durationMs: Date.now() - startedAt });
  } catch (error) {
    const aiError = toAiProviderError(error, provider);
    await recordAiRun({ ...run, status: "failed", durationMs: Date.now() - startedAt, errorCode: aiError.code });
    throw aiError;
  }

  let saved = 0;
  let refusal: string | null = null;
  for (const platform of POST_PLATFORMS) {
    const title = `${POST_PLATFORM_LABEL[platform]} post: ${product.name}`.slice(0, 300);
    const body = posts[platform].trim();
    const refused = refuseDraft({ subject: POST_PLATFORM_LABEL[platform], body }, product.name);
    if (refused) {
      refusal = refused;
      continue;
    }
    await createContent(
      product.business_id,
      {
        title, contentType: "social", offeringId: product.id, campaignId: null, brief: null, body, summary: null, audience: null,
        channel: null, cta: null, seoTitle: null, seoDescription: null,
      },
      "ai_generated",
      { launch_post: platform, prompt_version: LAUNCH_POSTS_PROMPT_VERSION, input_hash: inputHash },
    );
    saved += 1;
  }
  if (saved === 0) throw new Error(`${refusal ?? "No post was written."} Try again.`);
  return saved;
}
