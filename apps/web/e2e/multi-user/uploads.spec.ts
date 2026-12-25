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

/** MKT-07, FND-12: the same bucket and its limits (ARK-09), from Discovery. Every type each screen offers is taken. */
test("marketing files and the data room take every type they offer, and refuse wrong types and oversized files", async ({ page }) => {
  test.setTimeout(180_000);
  const { id: businessId, slug } = loadTenants().businesses.B;
  const office = "application/vnd.openxmlformats-officedocument";
  const shared: Record<string, string> = {
    pdf: "application/pdf", png: "image/png", jpg: "image/jpeg",
    docx: `${office}.wordprocessingml.document`, xlsx: `${office}.spreadsheetml.sheet`, pptx: `${office}.presentationml.presentation`,
  };
  await loginAs(page, "ownerB");

  await page.goto(`/${slug}/discovery/marketing/assets`);
  const asset = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
    await page.getByLabel("File", { exact: true }).setInputFiles(file);
    await page.getByRole("button", { name: "Upload" }).click();
  };
  await asset({ ...HTML, name: "page.pdf" });
  await expect(page.getByText("The file's type does not match its extension.")).toBeVisible();
  await asset(HUGE);
  await expect(page.getByText("Files must be 4 MB or smaller.")).toBeVisible();
  const marketing = { ...shared, webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
  for (const [extension, mimeType] of Object.entries(marketing)) {
    await asset({ name: `e2e-qa-asset.${extension}`, mimeType, buffer: PDF });
    await expect(page.locator("li", { hasText: `e2e-qa-asset.${extension}` }).first()).toBeVisible();
  }

  await page.goto(`/${slug}/discovery/funding/data-room`);
  const placeholder = page.locator("form", { has: page.locator("#ph-name") });
  await placeholder.locator("#ph-name").fill("e2e-qa Pitch deck");
  await placeholder.getByRole("button", { name: "Add", exact: true }).click();
  const row = page.locator("ul.divide-y > li", { hasText: "e2e-qa Pitch deck" }).first();
  await expect(row).toBeVisible();
  await row.getByText("Upload the file").click();
  const upload = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
    await row.getByLabel("File", { exact: true }).setInputFiles(file);
    await row.getByRole("button", { name: "Upload" }).click();
  };
  await upload({ ...HTML, name: "page.pdf" });
  await expect(row.getByText("The file's type does not match its extension.")).toBeVisible();
  await upload(HUGE);
  await expect(row.getByText("Files must be 4 MB or smaller.")).toBeVisible();
  await upload({ name: "e2e-qa-deck.pptx", mimeType: shared.pptx!, buffer: PDF });

  const stored = async (names: string[]) =>
    ((await adminClient("core").from("attachments").select("file_name").eq("business_id", businessId).in("file_name", names)).data ?? []).map((r) => r.file_name).sort();
  await expect.poll(() => stored(["page.pdf", "huge.pdf", "e2e-qa-deck.pptx"])).toEqual(["e2e-qa-deck.pptx"]);
  const assets = Object.keys(marketing).map((extension) => `e2e-qa-asset.${extension}`).sort();
  expect(await stored(assets)).toEqual(assets);
});

/** ARK-09: forms outside the shared upload form stop at the field, not on the error page. */
test("a bank statement that is too big is stopped in the form, with the reason", async ({ page }) => {
  const { id: businessId, slug } = loadTenants().businesses.B;
  const account = await adminClient("gst").from("bank_accounts").insert({ business_id: businessId, name: "e2e-qa Upload Bank" }).select("id").single();
  expect(account.error).toBeNull();
  await loginAs(page, "ownerB");
  await page.goto(`/${slug}/finance/banking/${account.data!.id}`);
  const field = page.locator("#statement_file");
  await field.setInputFiles({ ...HUGE, name: "huge.csv", mimeType: "text/csv" });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  expect(await field.evaluate((el: HTMLInputElement) => el.validationMessage)).toBe("Files must be 4 MB or smaller.");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toHaveCount(0);
  await field.setInputFiles({ name: "ok.csv", mimeType: "text/csv", buffer: Buffer.from("Date,Narration,Withdrawal Amt,Deposit Amt,Closing Balance\n01/12/2026,e2e-qa deposit,,100,100\n") });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("e2e-qa deposit").filter({ visible: true }).first()).toBeVisible();
});
