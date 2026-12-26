"use server";

import { getBusinessTimeZone } from "@cofounderai/core/businesses/time-zone";
import { instantInZone } from "@cofounderai/core/lib/business-time";
import { businessPath } from "@/lib/business-path";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@cofounderai/core/rbac/require-permission";
import {
  createEvent,
  rescheduleEvent,
  setEventAssignees,
  updateEventDescription,
  cancelEvent,
  deleteEvent,
} from "@cofounderai/module-fsm/lib/events/mutations";
import { setTechnicianStatus } from "@cofounderai/module-fsm/lib/employees/mutations";
import type { EventKind } from "@cofounderai/module-fsm/lib/events/types";
import type { CreateEventActionState } from "@cofounderai/module-fsm/components/schedule/create-event-dialog";

async function schedulePath(businessId: string) {
  return `${await businessPath(businessId)}/service/schedule`;
}

/** ARK-58: the form sends a wall-clock time with no zone. It means the business's clock,
 * not the server's, which is 5.5 hours behind India. */
function toIso(value: FormDataEntryValue | null, timeZone: string): string | null {
  const str = String(value ?? "").trim();
  if (!str || Number.isNaN(Date.parse(`${str}Z`))) return null;
  return instantInZone(str, timeZone).toISOString();
}

export async function createEventAction(businessId: string, _prevState: CreateEventActionState, formData: FormData): Promise<CreateEventActionState> {
  try {
    await requirePermission(businessId, "schedule.manage");

    const timeZone = await getBusinessTimeZone(businessId);
    const kind = String(formData.get("kind") ?? "work") as EventKind;
    const jobId = String(formData.get("job_id") ?? "").trim() || undefined;
    const opportunityId = String(formData.get("opportunity_id") ?? "").trim() || undefined;
    const startsAt = toIso(formData.get("starts_at"), timeZone);
    if (!startsAt) throw new Error("A start date/time is required.");

    const id = await createEvent(businessId, {
      kind,
      jobId,
      opportunityId,
      startsAt,
      endsAt: toIso(formData.get("ends_at"), timeZone),
      allDay: formData.get("all_day") === "on",
      description: String(formData.get("description") ?? ""),
      arrivalWindowStart: toIso(formData.get("arrival_window_start"), timeZone),
      arrivalWindowEnd: toIso(formData.get("arrival_window_end"), timeZone),
      assigneeEmployeeIds: formData.getAll("employee_ids").map(String),
    });

    revalidatePath(await schedulePath(businessId));
    return { success: true, id };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not create event." };
  }
}

export async function rescheduleEventAction(businessId: string, eventId: string, startsAt: string, endsAt: string | null): Promise<void> {
  await requirePermission(businessId, "schedule.manage");
  await rescheduleEvent(eventId, businessId, { startsAt, endsAt });
  revalidatePath(await schedulePath(businessId));
}

export async function reassignEventAction(businessId: string, eventId: string, employeeIds: string[]): Promise<void> {
  await requirePermission(businessId, "schedule.manage");
  await setEventAssignees(eventId, businessId, employeeIds);
  revalidatePath(await schedulePath(businessId));
}

export async function updateEventDescriptionAction(businessId: string, eventId: string, description: string): Promise<void> {
  await requirePermission(businessId, "schedule.manage");
  await updateEventDescription(eventId, businessId, description);
  revalidatePath(await schedulePath(businessId));
}

export async function cancelEventAction(businessId: string, eventId: string): Promise<void> {
  await requirePermission(businessId, "schedule.manage");
  await cancelEvent(eventId, businessId);
  revalidatePath(await schedulePath(businessId));
}

export async function deleteEventAction(businessId: string, eventId: string): Promise<void> {
  await requirePermission(businessId, "schedule.manage");
  await deleteEvent(eventId, businessId);
  revalidatePath(await schedulePath(businessId));
}

export async function setTechnicianStatusAction(businessId: string, userId: string, isTechnician: boolean): Promise<void> {
  await requirePermission(businessId, "schedule.manage");
  await setTechnicianStatus(businessId, userId, isTechnician);
  revalidatePath(await schedulePath(businessId));
}
