import { expect, test } from "@playwright/test";
import { adminClient, loadTenants } from "../support/tenants";
import { loginAs } from "./support";

/**
 * ARK-42: iOS zooms the page in when a field with text under 16px is tapped. These fields sit
 * on pages that need a record, which e2e/iphone/screens.spec.ts can't open by itself.
 */
test("the fields on a job, a Service opportunity and a bank account are readable without zooming on a phone", async ({ page }) => {
  test.setTimeout(90_000);
  const t = loadTenants();
  const { id: business_id, slug } = t.businesses.B;
  const fsm = adminClient("fsm");
  const insert = async (row: PromiseLike<{ data: { id: string } | null; error: unknown }>) => {
    const { data, error } = await row;
    expect(error).toBeNull();
    return data!.id;
  };
  const party_id = await insert(adminClient("core").from("parties").insert({ business_id, name: "e2e-qa Phone Customer" }).select("id").single());
  const job = await insert(fsm.from("jobs").insert({ business_id, party_id, created_by: t.users.ownerB.id }).select("id").single());
  const opportunity = await insert(fsm.from("opportunities").insert({ business_id, party_id, created_by: t.users.ownerB.id }).select("id").single());
  const account = await insert(adminClient("gst").from("bank_accounts").insert({ business_id, name: "e2e-qa Phone Bank" }).select("id").single());

  await page.setViewportSize({ width: 390, height: 844 });
  await loginAs(page, "ownerB");
  for (const [path, label] of [
    [`service/jobs/${job}`, "Add a tag"],
    [`service/opportunities/${opportunity}`, "Add a tag"],
    [`finance/banking/${account}`, "Or paste the CSV"],
  ] as const) {
    await page.goto(`/${slug}/${path}`);
    await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    const small = await page.locator("input, select, textarea").evaluateAll((fields) =>
      fields
        .filter((el) => !/^(hidden|checkbox|radio|file|submit|button|range|color)$/.test(el.getAttribute("type") ?? ""))
        .filter((el) => el.getBoundingClientRect().width > 1 && parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => el.getAttribute("aria-label") ?? el.getAttribute("name") ?? el.id),
    );
    expect(small, path).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(1);
  }
});
