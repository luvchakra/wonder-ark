import { createAdminClient } from "../db/admin";
import { emailOperators, operatorEmails } from "../email/operator-email";
import { SITE_URL } from "../site";
import { describeCrash, type Crash, type CrashInput } from "./crash-report";
import type { OpsAlert } from "./platform-health";

/**
 * HUB-03 / PLATFORM-P1-07.4: emails platform operators when the live app crashes. The daily
 * health check (platform-ops-alerts.ts) looks at queues, integrations and the database; it
 * never saw a page that failed. Each distinct crash is one episode in platform.ops_alerts
 * (its partial unique index allows one open episode per key), emailed once, and resolved by
 * the daily check after a week without it happening again.
 *
 * Needs the database: with it unreachable a crash can't be recorded or emailed, because the
 * mailbox's settings live there too.
 */
export const CRASH_QUIET_DAYS = 7;
/** Emails per 24 hours, so an outage that breaks every page doesn't flood the inbox.
 * Counted apart, so browser reports can't use up the server's share. */
export const CRASH_EMAILS_PER_DAY = { server: 10, browser: 5 } as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** One instance writes the same crash at most this often. */
const REPEAT_MS = 10 * MINUTE;
const RETRY_MS = HOUR;

const recent = new Map<string, number>();

type StoredDetails = Crash["details"] & {
  lastAt: string;
  version: string | null;
  /** Set only when no email went out; the next occurrence after this time tries again. */
  retryAt?: string;
};

function emailBody(crash: Crash, details: StoredDetails): string {
  return [
    crash.message + ".",
    [
      `When: ${details.lastAt.slice(0, 16).replace("T", " ")} UTC`,
      `Version: ${details.version ?? "not recorded"}`,
      `Reference in the Vercel logs: ${details.reference ?? "none"}`,
    ].join("\n"),
    details.frames.length > 0 ? `Where in the code:\n${details.frames.join("\n")}` : null,
    `You won't get another email about this crash until it has stopped for ${CRASH_QUIET_DAYS} days and come back. The error's own text is left out because it can contain customer data.`,
    `Open alerts: ${SITE_URL}/platform/health`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Records one crash and emails operators if it is new. Never throws: it runs while another
 * error is being handled. Only the live site reports. */
export async function reportCrash(input: CrashInput, now = new Date()): Promise<void> {
  if (process.env.VERCEL_ENV !== "production") return;
  try {
    const crash = describeCrash(input);
    if (!crash) return;
    const last = recent.get(crash.key);
    if (last !== undefined && now.getTime() - last < REPEAT_MS) return;
    if (recent.size > 500) recent.clear();
    recent.set(crash.key, now.getTime());
    await recordCrash(crash, input.source, now);
  } catch (error) {
    console.error("[crash-alerts] could not report a crash:", error instanceof Error ? error.message : "unknown error");
  }
}

async function recordCrash(crash: Crash, source: CrashInput["source"], now: Date): Promise<void> {
  const platform = createAdminClient({ schema: "platform" });
  const details: StoredDetails = {
    ...crash.details,
    lastAt: now.toISOString(),
    version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
  };

  const inserted = await platform
    .from("ops_alerts")
    .insert({ alert_key: crash.key, severity: crash.severity, message: crash.message, details })
    .select("id")
    .single();
  let id = (inserted.data as { id: string } | null)?.id;
  if (inserted.error) {
    // 23505: an episode is already open for this crash.
    if (inserted.error.code !== "23505") throw new Error(inserted.error.message);
    // Its email never went out: exactly one caller wins this update and tries again.
    const claimed = await platform
      .from("ops_alerts")
      .update({ last_seen_at: details.lastAt, details })
      .eq("alert_key", crash.key)
      .is("resolved_at", null)
      .is("notified_at", null)
      .lt("details->>retryAt", details.lastAt)
      .select("id");
    if (claimed.error) throw new Error(claimed.error.message);
    id = (claimed.data as { id: string }[])[0]?.id;
    if (!id) {
      await touch(crash.key, details);
      return;
    }
  }

  let failure: string | null = null;
  let retry = true;
  try {
    const sent = await platform
      .from("ops_alerts")
      .select("id", { count: "exact", head: true })
      .like("alert_key", `crash.${source}.%`)
      .gte("notified_at", new Date(now.getTime() - 24 * HOUR).toISOString());
    if (sent.error) throw new Error(sent.error.message);
    if ((sent.count ?? 0) >= CRASH_EMAILS_PER_DAY[source]) {
      failure = `The limit of ${CRASH_EMAILS_PER_DAY[source]} crash emails a day was reached.`;
    } else {
      const severity = crash.severity === "critical" ? "Critical" : "Warning";
      const result = await emailOperators("crash-alert", await operatorEmails(), `[${severity}] ${crash.message}`, emailBody(crash, details));
      if (result.status !== "sent") failure = result.reason;
      retry = result.status === "failed";
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : "unknown error";
  }

  const outcome = failure
    ? { notify_error: failure, ...(retry ? { details: { ...details, retryAt: new Date(now.getTime() + RETRY_MS).toISOString() } } : {}) }
    : { notified_at: new Date().toISOString(), notify_error: null };
  const { error } = await platform.from("ops_alerts").update(outcome).eq("id", id!);
  if (error) throw new Error(error.message);
}

/** Notes that an already reported crash happened again, keeping a pending retry time. */
async function touch(key: string, details: StoredDetails): Promise<void> {
  const platform = createAdminClient({ schema: "platform" });
  const open = await platform.from("ops_alerts").select("id, details").eq("alert_key", key).is("resolved_at", null).maybeSingle();
  if (open.error) throw new Error(open.error.message);
  const row = open.data as { id: string; details: Partial<StoredDetails> } | null;
  if (!row) return;
  const retryAt = row.details.retryAt;
  const { error } = await platform
    .from("ops_alerts")
    .update({ last_seen_at: details.lastAt, details: retryAt ? { ...details, retryAt } : details })
    .eq("id", row.id);
  if (error) throw new Error(error.message);
}

/** The crash episodes the daily check must keep open: record_ops_alerts() resolves every open
 * key it isn't given, and a crash is over only once it has stayed away for a week. */
export async function crashesStillOpen(now = new Date()): Promise<OpsAlert[]> {
  const { data, error } = await createAdminClient({ schema: "platform" })
    .from("ops_alerts")
    .select("alert_key, severity, message, details")
    .like("alert_key", "crash.%")
    .is("resolved_at", null);
  if (error) throw new Error(error.message);
  const quietSince = new Date(now.getTime() - CRASH_QUIET_DAYS * 24 * HOUR).toISOString();
  return ((data ?? []) as { alert_key: string; severity: OpsAlert["severity"]; message: string; details: Partial<StoredDetails> }[])
    .filter((row) => (row.details.lastAt ?? "") >= quietSince)
    .map((row) => ({ key: row.alert_key, severity: row.severity, message: row.message, details: row.details }));
}
