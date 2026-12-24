import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

/** The first message from a new WhatsApp sender creates a lead in `crm` and publishes an event
 * in `core`. Each needs its own client: sent through the `crm` one, the event fails and Meta is
 * told the delivery failed. */
const { publish, createParty } = vi.hoisted(() => ({ publish: vi.fn(), createParty: vi.fn(async () => ({ id: "party-1" })) }));
vi.mock("@cofounderai/core/events/mutations", () => ({ publish }));
vi.mock("@cofounderai/core/parties/mutations", () => ({ createParty }));

import { captureLeadFromWhatsAppMessage } from "./lead-capture";

describe("captureLeadFromWhatsAppMessage", () => {
  it("publishes the new lead's event through the core client", async () => {
    const query = {
      select: () => query,
      eq: () => query,
      insert: () => query,
      maybeSingle: async () => ({ data: null, error: null }),
      single: async () => ({ data: { id: "lead-1", party_id: "party-1", source: "whatsapp" }, error: null }),
    };
    const crm = { from: () => query } as unknown as SupabaseClient;
    const core = {} as SupabaseClient;
    const result = await captureLeadFromWhatsAppMessage("b1", { partyId: null, externalActorId: "9198", senderPhone: "+9198" }, { crm, core });
    expect(result).toEqual({ leadId: "lead-1", partyId: "party-1", alreadyCaptured: false, createdParty: true });
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0]![0]).toMatchObject({ businessId: "b1", type: "crm.lead.created" });
    expect(publish.mock.calls[0]![1]).toBe(core);
  });
});
