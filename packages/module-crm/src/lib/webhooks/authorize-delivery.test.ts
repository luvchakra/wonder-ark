import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// CRM-META-APP-01: a delivery may write only for accounts whose own App Secret signed it.

const h = vi.hoisted(() => ({ rows: [] as { id: string; external_account_id: string; app_secret_encrypted: string | null }[], from: vi.fn() }));
vi.mock("@cofounderai/core/crypto/api-key", () => ({ decryptApiKey: (v: string) => v.replace("enc:", "") }));
vi.mock("@cofounderai/core/db/admin", () => ({ createAdminClient: () => ({ from: h.from }) }));

const { authorizeMetaDelivery } = await import("./authorize-delivery");

const rawBody = '{"object":"page"}';
const sign = (secret: string) => `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
const run = (signature: string | null, externalAccountIds: string[], platformSecret: string | null = null) =>
  authorizeMetaDelivery("meta", { rawBody, signature, platformSecret, provider: "instagram", externalAccountIds });

beforeEach(() => {
  h.rows = [
    { id: "row-a", external_account_id: "ig-a", app_secret_encrypted: "enc:secret-a" },
    { id: "row-b", external_account_id: "ig-b", app_secret_encrypted: "enc:secret-b" },
    { id: "row-old", external_account_id: "ig-old", app_secret_encrypted: null },
  ];
  h.from.mockReset().mockImplementation(() => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq"]) q[m] = () => q;
    q.in = async (_c: string, ids: string[]) => ({ data: h.rows.filter((r) => ids.includes(r.external_account_id)), error: null });
    return q;
  });
});

describe("authorizeMetaDelivery", () => {
  it("allows the account whose secret signed the body", async () => {
    expect(await run(sign("secret-a"), ["ig-a"])).toEqual({ accountRowIds: ["row-a"], authentic: true });
  });

  it("never lets one business's secret write for another's account", async () => {
    expect(await run(sign("secret-a"), ["ig-b"])).toEqual({ accountRowIds: [], authentic: false });
    expect(await run(sign("secret-a"), ["ig-a", "ig-b"])).toEqual({ accountRowIds: ["row-a"], authentic: true });
  });

  it("uses the platform secret only for an account with none of its own", async () => {
    expect((await run(sign("platform"), ["ig-a", "ig-old"], "platform")).accountRowIds).toEqual(["row-old"]);
    expect(await run(sign("anything"), ["ig-old"])).toEqual({ accountRowIds: [], authentic: false });
  });

  it("refuses an unknown account unless the platform secret signed it", async () => {
    expect((await run(sign("secret-a"), ["nobody"])).authentic).toBe(false);
    expect(await run(sign("platform"), ["nobody"], "platform")).toEqual({ accountRowIds: [], authentic: true });
  });

  it("refuses a missing or malformed signature without touching the database", async () => {
    for (const signature of [null, "sha256=deadbeef", "sha1=abc"]) expect((await run(signature, ["ig-a"])).authentic).toBe(false);
    expect(h.from).not.toHaveBeenCalled();
  });
});
