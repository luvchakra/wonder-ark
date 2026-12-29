import { z } from "zod";
import { withBrandName } from "../lib/brand";

/**
 * PLATFORM-P1-07.4 (owner, 2026-12-27: "keep that text box editable so I can change the email
 * address to which emails are being sent to me"). The owner sets where WonderArk's own operator
 * emails go on the WonderApps portal's Email page. WonderArk tells the portal once a day what it
 * sends (`publishPortalEmails`), and asks for the addresses just before each one
 * (`portalRecipients`).
 *
 * Only emails to the platform's operators ask. Emails to members and customers never do; they
 * are listed as `fixed`, for information. An address from the portal is only ever a recipient:
 * who may open the admin portal is decided in rbac/platform-admin.ts and never reads this.
 *
 * Only the live site calls the portal, because each question adds one to the owner's count.
 */
const PORTAL_URL = "https://wonderapps.biz/api/app-emails";
const TIMEOUT_MS = 4_000;

export type OperatorEmailId = "crash-alert" | "health-alert";

type PortalEmail = { id: string; category: "alerts" | "signin" | "accounts" | "reports" | "copies"; name: string; subject: string; about: string; often: string };

const OPERATOR_EMAILS: readonly (PortalEmail & { id: OperatorEmailId })[] = [
  {
    id: "crash-alert",
    category: "alerts",
    name: "Crash alert",
    subject: "[Critical] or [Warning] WonderArk crashed on (page)",
    about: "A page or a background job on the live site failed.",
    often: "Once per new crash, as it happens, at most 15 a day",
  },
  {
    id: "health-alert",
    category: "alerts",
    name: "Health alert",
    subject: "[Critical] or [Warning] (what is wrong)",
    about: "The daily check found a problem with the database, waiting jobs, billing messages, exports, AI, WhatsApp or account emails.",
    often: "Once per new problem, from a check that runs once a day",
  },
];

const FIXED_EMAILS: readonly (PortalEmail & { fixed: string })[] = [
  {
    id: "account-emails",
    category: "signin",
    name: "Account emails",
    subject: "Confirm your email, Reset your password, Your password was changed, Your account was deleted",
    about: "Emails about signing in to WonderArk and about the account itself.",
    often: "Each time the account's owner asks for one or changes the account",
    fixed: "Goes to the address of the account",
  },
  {
    id: "business-notices",
    category: "accounts",
    name: "Business notices",
    subject: "GST return due, plan and payment notices, someone joined, job reminders, new customer reply",
    about: "Emails to the people who run a business on WonderArk, about that business.",
    often: "When something happens in the business, or a date comes near",
    fixed: "Goes to the address of the account",
  },
  {
    id: "test-emails",
    category: "copies",
    name: "Test emails",
    subject: "WonderArk test email, Your mailbox is connected, [Test] campaign email",
    about: "A test someone sends by pressing a button in WonderArk.",
    often: "Each time the button is pressed",
    fixed: "Goes to the address typed in, the account's own address or the connected mailbox",
  },
];

/** The key, on the live site only. Anywhere else nothing is asked, listed or counted. */
export function portalKey(): string | null {
  return process.env.VERCEL_ENV === "production" ? process.env.PORTAL_EMAIL_KEY || null : null;
}

function post(key: string, body: unknown): Promise<Response> {
  return fetch(PORTAL_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    // Covers reading the answer as well as waiting for it.
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

const answerSchema = z.object({ ok: z.literal(true), to: z.array(z.string().trim().email().max(254)).max(50) });

/**
 * Where one email goes now. Call it only when the email is about to be sent: the portal counts
 * each call. An empty list means the owner switched the email off. Without a usable answer the
 * email goes to `fallback`, WonderArk's own setting, so an alert is never lost to the portal.
 */
export async function portalRecipients(id: OperatorEmailId, fallback: string[]): Promise<string[]> {
  const key = portalKey();
  if (!key) return fallback;
  try {
    const response = await post(key, { send: id });
    if (!response.ok) throw new Error(`answered ${response.status}`);
    return answerSchema.parse(await response.json()).to;
  } catch (error) {
    console.error(`[portal-emails] ${id}: using WonderArk's own setting:`, reason(error));
    return fallback;
  }
}

/** Tells the portal what WonderArk sends. `operators` is only the portal's starting value. Never throws. */
export async function publishPortalEmails(operators: string[]): Promise<"published" | "failed" | "not set up"> {
  const key = portalKey();
  if (!key) return "not set up";
  try {
    const response = await post(key, { emails: [...OPERATOR_EMAILS.map((email) => ({ ...named(email), to: operators })), ...FIXED_EMAILS.map(named)] });
    if (!response.ok) throw new Error(`answered ${response.status}`);
    console.info("[portal-emails] list published");
    return "published";
  } catch (error) {
    console.error("[portal-emails] list not published:", reason(error));
    return "failed";
  }
}

/** BRAND-14: the list above is written with the default name; the portal is sent the published one. */
function named<T extends PortalEmail>(email: T): T {
  return { ...email, subject: withBrandName(email.subject), about: withBrandName(email.about) };
}

/** Never the answer itself, which holds addresses. */
function reason(error: unknown): string {
  if (error instanceof z.ZodError || error instanceof SyntaxError) return "the answer wasn't understood";
  return error instanceof Error ? error.message : "unknown error";
}
