import { expect, test } from "@playwright/test";
import { adminClient, loadTenants } from "../support/tenants";
import { loginAs } from "./support";

const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");
const HTML = { name: "page.html", mimeType: "text/html", buffer: Buffer.from("<script>1</script>") };
const HUGE = { name: "huge.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(6 * 1024 * 1024) };

/** ARK-09, through the screens and real storage. */
test("Service job files and Finance evidence refuse wrong types and oversized files, and take a good one", async ({ page }) => {
  test.setTimeout(120_000);
  const t = loadTenants();
  const { id: businessId, slug } = t.businesses.B;
  const core = adminClient("core");
  const party = await core.from("parties").insert({ business_id: businessId, name: "e2e-qa Upload Customer" }).select("id").single();
  expect(party.error).toBeNull();
  const job = await adminClient("fsm").from("jobs").insert({ business_id: businessId, party_id: party.data!.id, created_by: t.users.ownerB.id }).select("id").single();
  expect(job.error).toBeNull();
  await loginAs(page, "ownerB");

  await page.goto(`/${slug}/service/jobs/${job.data!.id}`);
  await page.getByRole("tab", { name: "Field work" }).click();
  await expect(page.getByRole("button", { name: "Add photo, video, or PDF" })).toBeVisible();
  const jobFile = page.locator('input[type="file"]');
  await jobFile.setInputFiles(HTML);
  await expect(page.getByText("Upload a photo, video or PDF.")).toBeVisible();
  await jobFile.setInputFiles(HUGE);
  await expect(page.getByText("Files must be 4 MB or smaller.")).toBeVisible();
  await jobFile.setInputFiles({ name: "साइट फोटो.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByRole("link", { name: "साइट फोटो.pdf" })).toBeVisible();

  await page.goto(`/${slug}/finance/evidence`);
  const upload = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
    await page.getByLabel("File", { exact: true }).setInputFiles(file);
    await page.getByLabel("Evidence type").selectOption("other");
    await page.getByRole("button", { name: "Upload evidence" }).click();
  };
  await upload(HTML);
  await expect(page.getByText("Upload a PDF, image, Word, Excel or CSV file.")).toBeVisible();
  await upload(HUGE);
  await expect(page.getByText("Files must be 4 MB or smaller.")).toBeVisible();
  await upload({ name: "e2e-qa-notice.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByText("e2e-qa-notice.pdf").filter({ visible: true }).first()).toBeVisible();

  const { data } = await core.from("attachments").select("file_name, content_type").eq("business_id", businessId).in("file_name", ["page.html", "huge.pdf", "e2e-qa-notice.pdf", "साइट फोटो.pdf"]);
  expect((data ?? []).map((row) => row.content_type)).toEqual(["application/pdf", "application/pdf"]);
});
