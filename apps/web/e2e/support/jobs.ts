import { createCipheriv, randomBytes } from "node:crypto";
import { expect, type APIRequestContext } from "@playwright/test";
import { QA_PREFIX, adminClient, loadTenants } from "./tenants";

/**
 * What the scheduled-job and incoming-message specs share (ARK-04, closing G-03 and G-05 of
 * docs/testing/E2E_COVERAGE_GAPS.md). They act on every business in the database, which is
 * only safe because playwright.config.ts refuses anything but a throwaway local stack.
 */

type Row = Record<string, unknown> & { id: string };

/** Inserts one row with the service role and returns it. */
export async function insertRow(schema: string, table: string, values: Record<string, unknown>): Promise<Row> {
  const { data, error } = await adminClient(schema).from(table).insert(values).select("*").single();
  if (error) throw new Error(`Could not insert into ${schema}.${table}: ${error.message}`);
  return data as Row;
}

export async function rows(schema: string, table: string, match: Record<string, unknown>, columns = "*"): Promise<Record<string, unknown>[]> {
  const { data, error } = await adminClient(schema).from(table).select(columns).match(match);
  if (error) throw new Error(`Could not read ${schema}.${table}: ${error.message}`);
  return (data ?? []) as unknown as Record<string, unknown>[];
}

/** Runs `body` with a business of its own in tenant B's account, so parallel specs never see
 * each other's rows, and removes it (and everything in it) afterwards. */
export async function withBusiness(name: string, modules: string[], body: (businessId: string) => Promise<void>): Promise<void> {
  const { accountId } = loadTenants().businesses.B;
  const business = await insertRow("core", "businesses", { account_id: accountId, name: `${QA_PREFIX} ${name}` });
  try {
    for (const key of modules) await insertRow("core", "licenses", { account_id: accountId, business_id: business.id, module_key: key, status: "active" });
    await body(business.id);
  } finally {
    const { error } = await adminClient("core").from("businesses").delete().eq("id", business.id);
    if (error) throw new Error(`Could not remove the test business: ${error.message}`);
  }
}

/** Calls a scheduled job on the running app the way the scheduler does. */
export async function runJob(request: APIRequestContext, job: string): Promise<Record<string, unknown>> {
  const response = await request.get(`/api/cron/${job}`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

/** The packed format of core crypto/api-key.ts#encryptApiKey: iv, auth tag, ciphertext. */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(process.env.API_KEY_ENCRYPTION_SECRET!, "base64"), iv);
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

const MINUTE = 60_000;
export const minutesFromNow = (minutes: number): string => new Date(Date.now() + minutes * MINUTE).toISOString();
export const daysFromNow = (days: number): string => minutesFromNow(days * 24 * 60);
