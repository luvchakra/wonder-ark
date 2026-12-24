import { expect, test } from "@playwright/test";
import { adminClient, loadTenants } from "../support/tenants";
import { loginAs } from "./support";

/**
 * DISC-LAUNCH-P0-01.1: from a website address to a running campaign, through the real pages.
 * The local stack has no AI provider, so what the AI would write is stored for it between
 * steps, and the first press doubles as the provider-down check. No email leaves: the mailbox
 * is a stored row, and only the daily check sends.
 */
test.describe.configure({ mode: "serial", timeout: 120_000 });

const db = () => adminClient("discovery");
const SITE = "https://e2e-qa-launch.example.com";
let start = "";
let workspace = "";
let product = "";

/** The row (or rows) a seeding query returned. The client is untyped, so the shape is named here. */
async function must<T = { id: string }>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error || data == null) throw new Error(error?.message ?? "no row");
  return data as T;
}

test("walks from the profile to sending, one question at a time", async ({ page }) => {
  const { slug, id: businessId } = loadTenants().businesses.A2;
  await loginAs(page, "ownerA");

  // One field to start from. Reading needs an AI provider: without one it says why.
  await page.goto(`/${slug}/discovery/offerings`);
  await expect(page.getByRole("button", { name: "Find customers" })).toBeVisible();
  product = (
    await must(db().from("products").upsert({ business_id: businessId, name: "e2e-qa Stock App", website: SITE }).select("id").single())
  ).id;
  workspace = (await must(db().from("workspaces").select("id").eq("product_id", product).single())).id;
  start = `/${slug}/discovery/offerings/start/${product}`;
  await page.goto(`${start}?go=1`);
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 60_000 });
  await expect(page).not.toHaveURL(/go=1/);

  // Your business: what the AI read, and three things to correct.
  await must(
    db()
      .from("products")
      .update({
        product_profile: {
          description: "Stock software for small shops", category: "Software", problem: "Lost stock", solution: "Counts it", features: [], differentiators: [],
          target_industries: ["Retail"], target_roles: ["Owner"], use_cases: [], pricing_summary: null, competitive_positioning: "", confidence: 0.8,
        },
      })
      .eq("id", product)
      .select("id")
      .single(),
  );
  await must(
    db()
      .from("icp_profiles")
      .upsert(
        { workspace_id: workspace, name: "Small shops", description: "Independent shops with a stock room", industries: ["Retail"], geographies: ["India"], roles: ["Owner"], pain_points: ["Slow stock counts"], status: "draft" },
        { onConflict: "workspace_id" },
      )
      .select("id")
      .single(),
  );
  await page.goto(start);
  await expect(page.getByRole("heading", { name: "Is this right?" })).toBeVisible();
  await page.getByLabel("Kinds of company to find").fill("Retail, Pharmacies");
  await page.getByRole("button", { name: "Looks right, find companies" }).click();
  await expect(page.getByText("No more companies are waiting")).toBeVisible({ timeout: 60_000 });
  const icp = await must<{ status: string; industries: string[] }>(db().from("icp_profiles").select("status, industries").eq("workspace_id", workspace).single());
  expect(icp).toEqual({ status: "approved", industries: ["Retail", "Pharmacies"] });

  // Companies: ticked, and only what is ticked is kept.
  await must(
    db()
      .from("prospect_suggestions")
      .insert([
        { workspace_id: workspace, company_name: "e2e-qa Corner Shop", website: "https://e2e-qa-corner.invalid", industry: "Retail", match_reason: "Runs three shops" },
        { workspace_id: workspace, company_name: "e2e-qa Pharmacy", website: "https://e2e-qa-pharmacy.invalid", industry: "Pharmacies", match_reason: "Opened a second branch" },
      ])
      .select("id"),
  );
  await page.reload();
  await page.getByRole("button", { name: "Write to these companies" }).click();
  await expect(page.getByText("2 companies chosen. We found no email address for any of them.")).toBeVisible({ timeout: 60_000 });

  // With an address, the emails can be written; the provider being down is said, not hidden.
  await must(db().from("prospects").update({ company_email: "info@e2e-qa-corner.invalid" }).eq("workspace_id", workspace).eq("company_name", "e2e-qa Corner Shop").select("id"));
  await page.goto(start);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 60_000 });
  const campaign = await must<{ id: string; status: string }>(db().from("outreach_campaigns").select("id, status").eq("workspace_id", workspace).single());
  expect(campaign.status).toBe("draft");

  const steps = await must<{ id: string; position: number }[]>(db().from("outreach_campaign_steps").select("id, position").eq("campaign_id", campaign.id));
  await must(
    db()
      .from("outreach_templates")
      .upsert(
        steps.map((step) => ({ campaign_id: campaign.id, step_id: step.id, workspace_id: workspace, segment: "general", subject: `Stock counts at {{company}}`, body: `Hello, a short note about stock at {{company}} (${step.position}).`, origin: "ai_generated" })),
        { onConflict: "step_id,segment" },
      )
      .select("id"),
  );

  // Emails are written; a mailbox is the one thing left.
  await page.goto(start);
  await expect(page.getByRole("heading", { name: /Connect the mailbox/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start sending" })).toHaveCount(0);
  // DISC-CAMP-P0-02.5: it is connected on the business's Mailbox page, once.
  await page.getByRole("link", { name: "Connect mailbox" }).click();
  await expect(page.getByRole("heading", { name: "Mailbox", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await must(
    db()
      .from("sender_mailboxes")
      .upsert({ business_id: loadTenants().businesses.A.id, from_name: "e2e-qa Sender", from_email: "sender@e2e-qa.invalid", smtp_host: "smtp.e2e-qa.invalid", smtp_port: 465, username: "sender", secret_encrypted: "unused", status: "verified", verified_at: new Date().toISOString() }, { onConflict: "business_id" })
      .select("id")
      .single(),
  );

  // Start: the real email first, then a confirmation, and only then is anyone enrolled.
  await page.goto(start);
  await expect(page.getByText("Stock counts at e2e-qa Corner Shop").first()).toBeVisible();
  await page.getByRole("button", { name: "Start sending" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  expect((await must<{ status: string }>(db().from("outreach_campaigns").select("status").eq("id", campaign.id).single())).status).toBe("draft");
  await page.getByRole("alertdialog").getByRole("button", { name: "Start sending" }).click();
  await expect(page.getByRole("heading", { name: "Your campaign is running" })).toBeVisible({ timeout: 60_000 });
  const enrolled = await must(db().from("outreach_enrollments").select("id").eq("campaign_id", campaign.id));
  expect(enrolled).toHaveLength(1);
});

test("another tenant's flow can't be opened, by either address", async ({ page }) => {
  const t = loadTenants();
  await loginAs(page, "ownerB");
  await page.goto(start);
  await expect(page.getByRole("list", { name: "Steps" })).toHaveCount(0);
  await expect(page.getByText("e2e-qa Stock App")).toHaveCount(0);
  await page.goto(`/${t.businesses.B.slug}/discovery/offerings/start/${product}`);
  await expect(page.getByText("e2e-qa Stock App")).toHaveCount(0);
});

test.afterAll(async () => {
  if (product) await db().from("products").delete().eq("id", product);
  await db().from("sender_mailboxes").delete().eq("business_id", loadTenants().businesses.A.id).eq("from_email", "sender@e2e-qa.invalid");
});
