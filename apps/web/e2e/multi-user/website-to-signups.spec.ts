import { expect, test } from "@playwright/test";
import { adminClient, loadTenants } from "../support/tenants";
import { loginAs } from "./support";

/**
 * DISC-LAUNCH-P0-02.1: from a website to people signing up, through the real pages, with a
 * real visitor joining from a shared link. The local stack has no AI provider, so what the
 * AI would write is stored for it between steps. Nothing is posted anywhere.
 */
test.describe.configure({ mode: "serial", timeout: 120_000 });

const db = () => adminClient("discovery");
let start = "";
let product = "";

async function must<T = { id: string }>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error || data == null) throw new Error(error?.message ?? "no row");
  return data as T;
}

test("opens a sign-up page and shows who joined from each link", async ({ page, browser }) => {
  const { slug, id: businessId } = loadTenants().businesses.A2;
  product = (
    await must(
      db()
        .from("products")
        .insert({ business_id: businessId, name: "e2e-qa Meal Box", website: "https://e2e-qa-meals.example.com", audience_type: "consumer", product_profile: { description: "Fresh meal kits for busy families.", category: "Food" } })
        .select("id")
        .single(),
    )
  ).id;
  const workspace = (await must(db().from("workspaces").select("id").eq("product_id", product).single())).id;
  start = `/${slug}/discovery/offerings/start/${product}`;
  await loginAs(page, "ownerA");

  // Sold to consumers, so the start page carries on here. No AI provider: it says why.
  await page.goto(`${start}?go=1`);
  await expect(page).toHaveURL(new RegExp(`${product}/people`));
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 60_000 });

  await must(
    db()
      .from("icp_profiles")
      .upsert(
        { workspace_id: workspace, name: "Busy parents", description: "Parents who cook on weeknights", geographies: ["Pune"], audience: { who: "Parents", goals: ["Eat well without planning"], interests: ["cooking"] }, status: "draft" },
        { onConflict: "workspace_id" },
      )
      .select("id")
      .single(),
  );
  await page.goto(`${start}/people`);
  await expect(page.getByLabel("The line under it")).toHaveValue("Fresh meal kits for busy families.");
  await page.getByLabel("What they follow").fill("cooking, parenting");
  await page.getByRole("button", { name: "Looks right, open my sign-up page" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 60_000 });
  const signup = await must<{ token: string; enabled: boolean }>(db().from("audience_signup_pages").select("token, enabled").eq("workspace_id", workspace).single());
  expect(signup.enabled).toBe(true);

  const post = await must(db().from("marketing_content").insert({ business_id: businessId, offering_id: product, title: "WhatsApp post", content_type: "social", status: "draft", body: "Dinner, sorted. Join us." }).select("id").single());
  await must(
    db().from("marketing_content_versions").insert({ business_id: businessId, content_id: post.id, version_number: 1, title: "WhatsApp post", body: "Dinner, sorted. Join us.", origin: "ai_generated", source_refs: { launch_post: "whatsapp" } }).select("id").single(),
  );
  await must(
    db()
      .from("prospect_suggestions")
      .insert({ workspace_id: workspace, kind: "channel", company_name: "e2e-qa Pune Parents", source: "e2e", source_name: "e2e-qa source", source_ref: "https://e2e-qa-forum.invalid/pune", match_reason: "Matches parenting", payload: { kind: "channel", name: "e2e-qa Pune Parents", channelType: "community" } })
      .select("id")
      .single(),
  );
  await page.goto(`${start}/people`);
  await expect(page.getByRole("heading", { name: "Your sign-up page is open" })).toBeVisible();
  const share = await page.getByRole("link", { name: "Open in WhatsApp" }).getAttribute("href");
  const link = new URL(share!).searchParams.get("text")!.split("\n").pop()!;
  expect(link).toContain(`/p/w/${signup.token}?utm_source=whatsapp`);

  // A place whose draft can't be written is kept, and says so.
  await page.getByRole("button", { name: "Write something for these" }).click();
  await expect(page.getByRole("button", { name: "Write it" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Added 1. None could be written for")).toBeVisible();

  // Someone who isn't signed in joins from the shared link.
  const visitor = await browser.newContext();
  const theirs = await visitor.newPage();
  await theirs.goto(new URL(link).pathname + new URL(link).search);
  await expect(theirs.getByRole("heading", { name: "e2e-qa Meal Box" })).toBeVisible();
  await theirs.getByLabel(/email/i).first().fill("e2e-qa-visitor@example.com");
  await theirs.getByRole("button", { name: "Join" }).click();
  await expect.poll(async () => (await must<unknown[]>(db().from("audience_leads").select("id").eq("workspace_id", workspace))).length).toBe(1);
  await visitor.close();

  await page.goto(`${start}/people`);
  await expect(page.getByText("1 joined from this")).toBeVisible();
  await expect(page.getByRole("link", { name: "See who joined" })).toBeVisible();
});

test("another tenant can't open it", async ({ page }) => {
  await loginAs(page, "ownerB");
  for (const path of [`${start}/people`, `/${loadTenants().businesses.B.slug}/discovery/offerings/start/${product}/people`]) {
    await page.goto(path);
    await expect(page.getByText("e2e-qa Meal Box")).toHaveCount(0);
  }
});

test.afterAll(async () => {
  if (product) await db().from("products").delete().eq("id", product);
});
