import { createClient as createCoreClient } from "@cofounderai/core/db/server";
import { hasModule, requireModule } from "@cofounderai/core/licensing/queries";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import { listWarehouses, listReservations, reserveStock, releaseStock, consumeStock, getAvailability, type ContractReservation } from "@cofounderai/module-inventory/contract/index";
import { listJobMaterialRequirement } from "./queries";
import type { JobPartsConsumptionLine, JobPartsReservationStatus, JobPartsShortageResolution, JobPartsShortfallLine } from "../jobs/types";

function fsmClient() {
  return createCoreClient({ schema: "fsm" });
}

/** The parts list every function below reserves/consumes/releases against is
 * `listJobMaterialRequirement()` (`./queries.ts`) -- the same read INT-03.1's job page
 * shows, so a job's displayed requirement and what actually moves stock are always one
 * source, never two. (That function's own docstring covers a schema-scoping bug fixed
 * there while inspecting this file for INT-03.1: F-14's reserve/consume/release had
 * never actually run a stock movement until that fix.) */
async function firstActiveWarehouseId(businessId: string): Promise<string | null> {
  const result = await listWarehouses(businessId);
  if (!result.ok || result.data.length === 0) return null;
  return result.data[0]!.id;
}

/** Everything a job does to stock carries this, so what it reserved can be told from what
 * other jobs did. */
const jobReference = (jobId: string) => `fsm.jobs:${jobId}`;

/** ARK-59: what this job itself still holds, never what it was planned to hold. */
async function jobReservations(businessId: string, jobId: string): Promise<ContractReservation[]> {
  const result = await listReservations(businessId, jobReference(jobId));
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

const heldFor = (held: ContractReservation[], itemId: string) =>
  held.filter((r) => r.itemId === itemId).reduce((sum, r) => sum + r.quantity, 0);

/** Gives back up to `quantity` of what the job holds of an item, from wherever it is held. */
async function releaseHeld(businessId: string, jobId: string, held: ContractReservation[], itemId: string, quantity: number): Promise<void> {
  let left = quantity;
  for (const r of held.filter((h) => h.itemId === itemId)) {
    const part = Math.min(left, r.quantity);
    if (part <= 0) break;
    const result = await releaseStock(businessId, itemId, r.warehouseId, part, jobReference(jobId));
    if (!result.ok) throw new Error(result.error);
    left -= part;
  }
}

async function releaseAllHeld(businessId: string, jobId: string): Promise<void> {
  const held = await jobReservations(businessId, jobId);
  for (const r of held) await releaseHeld(businessId, jobId, [r], r.itemId, r.quantity);
}

async function recordReservationOutcome(
  businessId: string,
  jobId: string,
  status: JobPartsReservationStatus,
  detail: JobPartsShortfallLine[],
): Promise<void> {
  const fsm = await fsmClient();
  await fsm
    .from("jobs")
    .update({ parts_reservation_status: status, parts_reservation_detail: detail, parts_reservation_checked_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("business_id", businessId);
}

/** "Job parts reserve on schedule" (F-14, status tracking added INT-03.2) -- best-effort:
 * neither an unlicensed `inventory` (ADR-10's own graceful degraded mode -- "the same
 * job completes cleanly with the parts as plain charges" per 02-FSM-PRD.md §7
 * acceptance criterion #4, which this extends to scheduling too) nor a stock shortfall
 * should ever block scheduling a job. A per-line reservation failure (not enough
 * available) no longer disappears silently: each one is recorded, and the job's overall
 * `parts_reservation_status` becomes `reserved` (every line succeeded),
 * `partially_reserved` (some did), or `unavailable` (none did) -- "partial availability
 * is explicit" and "user sees missing items," both this story's own acceptance criteria.
 *
 * Idempotent by construction: a job whose `parts_reservation_status` is already set has
 * already had a reservation attempt run, so this returns immediately rather than
 * re-attempting (and potentially double-reserving lines that already succeeded) -- a
 * deliberate retry (e.g. after replenishment) is INT-03.3's own explicit "Retry
 * Handoff" action, not something this function does on repeated invocation. */
export async function reserveJobParts(businessId: string, jobId: string): Promise<void> {
  await requireModule(businessId, "fsm");
  const licensed = await hasModule(businessId, "inventory");
  if (!licensed) return;

  const fsm = await fsmClient();
  const { data: existing } = await fsm.from("jobs").select("parts_reservation_status").eq("id", jobId).eq("business_id", businessId).maybeSingle();
  if (existing?.parts_reservation_status) return;

  const lines = await listJobMaterialRequirement(businessId, jobId);
  if (lines.length === 0) return;

  const warehouseId = await firstActiveWarehouseId(businessId);
  if (!warehouseId) return;

  // On a retry, only what the job doesn't already hold is reserved.
  const held = await jobReservations(businessId, jobId);
  const shortfalls: JobPartsShortfallLine[] = [];
  for (const line of lines) {
    const needed = line.quantity - heldFor(held, line.itemId);
    if (needed <= 0) continue;
    const result = await reserveStock(businessId, line.itemId, warehouseId, needed, jobReference(jobId)).catch(() => null);
    if (!result || !result.ok) {
      const availability = await getAvailability(businessId, line.itemId, warehouseId).catch(() => null);
      const available = availability?.ok ? (availability.data[0]?.available ?? 0) : 0;
      shortfalls.push({
        itemId: line.itemId,
        itemName: line.itemName,
        itemSku: line.itemSku,
        unit: line.unit,
        requested: line.quantity,
        shortfall: Math.max(needed - Math.max(available, 0), 0),
      });
    }
  }

  const status: JobPartsReservationStatus = shortfalls.length === 0 ? "reserved" : shortfalls.length === lines.length ? "unavailable" : "partially_reserved";
  await recordReservationOutcome(businessId, jobId, status, shortfalls);
}

/** Takes stock for a job from where the job reserved it, or the given warehouse if it holds
 * none. False when the stock isn't there. */
async function consumeForJob(
  businessId: string,
  jobId: string,
  held: ContractReservation[],
  fallbackWarehouseId: string,
  itemId: string,
  quantity: number,
): Promise<boolean> {
  const warehouseId = held.find((r) => r.itemId === itemId)?.warehouseId ?? fallbackWarehouseId;
  const result = await consumeStock(businessId, itemId, warehouseId, quantity, jobReference(jobId)).catch(() => null);
  return result?.ok === true;
}

/** "...consume on completion" (F-14) -- permanently consumes the planned quantity, using
 * what this job had reserved first (one step in the database). Same best-effort reasoning
 * as `reserveJobParts` -- a completed job is never rolled back over a stock shortfall. A
 * part that couldn't be taken from stock is recorded as not taken (ARK-60), never as used.
 * Whatever the job still holds afterwards goes back.
 *
 * INT-03.4: this is now the *fallback* -- if a technician already explicitly reported
 * actual/returned/wasted usage via `recordJobPartsConsumption()` (job's own
 * `parts_consumption` is set), that report already moved the real stock, so blindly
 * consuming the *planned* quantity here on top of it would double-consume. Jobs where
 * nobody ever reports detailed usage still get this planned-quantity behavior
 * unchanged -- detailed technician reporting is supported, not required. */
export async function consumeJobParts(businessId: string, jobId: string): Promise<void> {
  await requireModule(businessId, "fsm");
  const licensed = await hasModule(businessId, "inventory");
  if (!licensed) return;

  const fsm = await fsmClient();
  const { data: existing } = await fsm.from("jobs").select("parts_consumption").eq("id", jobId).eq("business_id", businessId).maybeSingle();
  if (existing?.parts_consumption) {
    await releaseAllHeld(businessId, jobId);
    return;
  }

  const lines = await listJobMaterialRequirement(businessId, jobId);
  if (lines.length === 0) return;

  const warehouseId = await firstActiveWarehouseId(businessId);
  if (!warehouseId) return;

  const held = await jobReservations(businessId, jobId);
  const taken = new Set<string>();
  for (const line of lines) {
    if (await consumeForJob(businessId, jobId, held, warehouseId, line.itemId, line.quantity)) taken.add(line.itemId);
  }
  await releaseAllHeld(businessId, jobId);

  // INT-03.5: also snapshot this fallback consumption into `parts_consumption` (as if
  // the whole planned quantity had been explicitly reported as `actual`) -- otherwise a
  // *later* explicit report on this same job (e.g. "actually 2 of these were never
  // used, return them") would compute its delta against an empty baseline and
  // re-consume the full amount a second time. Recording the assumed baseline here is
  // what makes `recordJobPartsConsumption()`'s delta math safe regardless of which path
  // a job's parts went through first.
  const fallbackRecorded: JobPartsConsumptionLine[] = lines.map((line) => ({
    itemId: line.itemId,
    itemName: line.itemName,
    itemSku: line.itemSku,
    unit: line.unit,
    planned: line.quantity,
    actual: taken.has(line.itemId) ? line.quantity : 0,
    returned: 0,
    wasted: 0,
    ...(taken.has(line.itemId) ? {} : { notTaken: true }),
  }));
  await fsm
    .from("jobs")
    .update({ parts_consumption: fallbackRecorded, parts_consumption_recorded_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("business_id", businessId);
}

/**
 * INT-03.4's "Technician Consumption -> Inventory" -- an explicit report of what was
 * actually used, distinct from the `planned` (originally reserved) quantity:
 * `actual` (installed/used) and `wasted` (used but not usefully, e.g. cut to waste,
 * damaged) both permanently leave stock (`consumeStock`, "outbound"); `returned`
 * releases its reservation back to available (`releaseStock`) -- covering "never left
 * the warehouse, wasn't needed after all." This is INT-03.5's own "support return of
 * unused reserved material" too, not a separate mechanism -- Reserved -> Used / Returned
 * / Wasted are the complete set of states this codebase's Inventory contract actually
 * tracks. A textbook "Issued" step (physically picked/handed to a technician, distinct
 * from merely reserved) has no backing state anywhere in the schema, and a genuine
 * issue-then-return round trip (parts that physically left the warehouse and came back)
 * needs an inbound movement type the contract doesn't expose -- INT-03.5's own
 * acceptance criterion ("only implement states supported by the existing FSM/Inventory
 * models") licenses leaving both unbuilt rather than inventing either.
 *
 * Idempotent by construction, and corrections stay auditable, via the same mechanism:
 * every call computes the *delta* from the job's last-recorded `parts_consumption`
 * (zero the first time) and only moves that delta -- an identical resubmission moves
 * nothing ("duplicate technician submission does not double-consume stock"), and a
 * genuine correction (the technician re-enters different numbers) moves exactly the
 * difference, not the full amount again. A delta that would *reduce* a prior
 * consumed/returned amount is skipped (un-consuming/un-releasing isn't a movement this
 * contract supports either) rather than silently ignored -- the new totals are still
 * recorded so the correction itself is visible, just not reflected in stock. This is
 * also why `consumeJobParts()`'s own fallback path now records its assumed
 * `parts_consumption` baseline (`actual: planned`) instead of leaving the column null --
 * without it, a job's *first* explicit correction after an unattended (fallback)
 * completion would compute its delta against zero and double-consume the full quantity
 * a second time.
 */
export async function recordJobPartsConsumption(
  businessId: string,
  jobId: string,
  lines: { itemId: string; actual: number; returned: number; wasted: number }[],
): Promise<void> {
  await requireModule(businessId, "fsm");
  await requirePermission(businessId, "jobs.edit");
  const licensed = await hasModule(businessId, "inventory");
  if (!licensed) throw new Error("Inventory isn't licensed for this business.");

  const requirement = await listJobMaterialRequirement(businessId, jobId);
  const requirementById = new Map(requirement.map((r) => [r.itemId, r]));

  const fsm = await fsmClient();
  const { data: existing } = await fsm.from("jobs").select("parts_consumption").eq("id", jobId).eq("business_id", businessId).maybeSingle();
  const previousById = new Map(((existing?.parts_consumption as JobPartsConsumptionLine[] | null) ?? []).map((l) => [l.itemId, l]));

  const warehouseId = await firstActiveWarehouseId(businessId);
  const held = warehouseId ? await jobReservations(businessId, jobId) : [];

  const recorded: JobPartsConsumptionLine[] = [];
  const failed: string[] = [];
  for (const line of lines) {
    const requirementLine = requirementById.get(line.itemId);
    if (!requirementLine) continue;
    const previous = previousById.get(line.itemId);
    const actual = Math.max(0, line.actual);
    const returned = Math.max(0, line.returned);
    const wasted = Math.max(0, line.wasted);

    if (warehouseId) {
      const deltaConsume = actual + wasted - ((previous?.actual ?? 0) + (previous?.wasted ?? 0));
      if (deltaConsume > 0 && !(await consumeForJob(businessId, jobId, held, warehouseId, line.itemId, deltaConsume))) {
        // ARK-60: stock didn't move, so the earlier figures stand and the person is told.
        failed.push(requirementLine.itemName);
        if (previous) recorded.push(previous);
        continue;
      }
      const deltaReturn = returned - (previous?.returned ?? 0);
      if (deltaReturn > 0) {
        // Read again: using parts above has already drawn on the reservation.
        await releaseHeld(businessId, jobId, await jobReservations(businessId, jobId), line.itemId, deltaReturn);
      }
    }

    recorded.push({
      itemId: line.itemId,
      itemName: requirementLine.itemName,
      itemSku: requirementLine.itemSku,
      unit: requirementLine.unit,
      planned: requirementLine.quantity,
      actual,
      returned,
      wasted,
    });
  }

  if (recorded.length > 0) {
    const { error } = await fsm
      .from("jobs")
      .update({ parts_consumption: recorded, parts_consumption_recorded_at: new Date().toISOString() })
      .eq("id", jobId)
      .eq("business_id", businessId);
    if (error) throw error;
  }
  if (failed.length > 0) {
    throw new Error(`Not enough stock to take ${failed.join(", ")}. Nothing was recorded for ${failed.length === 1 ? "it" : "them"}: correct the stock in Inventory, then record the usage again.`);
  }
}

/** "...release on cancellation" -- a cancelled job gives back what it reserved and nothing
 * else (ARK-59): a part it never managed to reserve may be held by another job. Cancelling
 * never consumes parts, and is never blocked by Inventory (the caller ignores a failure). If
 * the release fails, the job keeps its reserved badge, because the stock is still held.
 *
 * Also clears `parts_reservation_status` (INT-03.2): once released, nothing is actually
 * reserved for this job any more, so leaving a stale `reserved`/`partially_reserved`
 * badge showing on a cancelled job would be actively wrong, not just less rich. */
export async function releaseJobParts(businessId: string, jobId: string): Promise<void> {
  await requireModule(businessId, "fsm");
  const licensed = await hasModule(businessId, "inventory");
  if (!licensed) return;

  await releaseAllHeld(businessId, jobId);

  const fsm = await fsmClient();
  await fsm
    .from("jobs")
    .update({ parts_reservation_status: null, parts_reservation_detail: null, parts_reservation_checked_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("business_id", businessId);
}

/**
 * INT-03.3's "Parts Shortage -> FSM Exception" -- the human's explicit choice of how to
 * handle a job whose reservation came back `partially_reserved`/`unavailable`
 * (`parts_reservation_status`, INT-03.2). Deliberately does not attempt any of the four
 * resolutions itself: "reschedule" points at the job's own existing Schedule feature
 * (F-6), "substitute" at INT-05.2's future recommendation engine (not built yet), and
 * "await replenishment"/"obtain manually" are inherently things that happen outside
 * this system or via `retryJobPartsReservation()` below -- this function only records
 * which one the founder picked, satisfying "the user must explicitly choose the
 * resolution" without inventing mechanisms this story doesn't ask for.
 */
export async function resolveJobPartsShortage(
  businessId: string,
  jobId: string,
  resolution: JobPartsShortageResolution,
  note: string | null,
): Promise<void> {
  await requireModule(businessId, "fsm");
  await requirePermission(businessId, "jobs.edit");

  const fsm = await fsmClient();
  const { data: job, error: jobError } = await fsm
    .from("jobs")
    .select("parts_reservation_status")
    .eq("id", jobId)
    .eq("business_id", businessId)
    .maybeSingle();
  if (jobError) throw jobError;
  if (!job?.parts_reservation_status || job.parts_reservation_status === "reserved") {
    throw new Error("This job has no parts shortage to resolve.");
  }

  const { error } = await fsm
    .from("jobs")
    .update({ parts_shortage_resolution: resolution, parts_shortage_resolution_note: note, parts_shortage_resolved_at: new Date().toISOString() })
    .eq("id", jobId)
    .eq("business_id", businessId);
  if (error) throw error;
}

/**
 * The "retry" side of INT-03.2's own deferred idempotency note: clears a job's
 * reservation outcome (and any prior shortage resolution, now moot) and re-runs
 * `reserveJobParts()` -- e.g. after the founder chose "await replenishment" and stock
 * has since arrived. A deliberate, explicit user action, never automatic (no background
 * poller/cron watching for restocks -- Rule 6 territory this story doesn't need).
 */
export async function retryJobPartsReservation(businessId: string, jobId: string): Promise<void> {
  await requireModule(businessId, "fsm");
  await requirePermission(businessId, "jobs.edit");

  const fsm = await fsmClient();
  const { error } = await fsm
    .from("jobs")
    .update({
      parts_reservation_status: null,
      parts_reservation_detail: null,
      parts_reservation_checked_at: null,
      parts_shortage_resolution: null,
      parts_shortage_resolution_note: null,
      parts_shortage_resolved_at: null,
    })
    .eq("id", jobId)
    .eq("business_id", businessId);
  if (error) throw error;

  await reserveJobParts(businessId, jobId);
}
