import { afterEach, describe, expect, it, vi } from "vitest";
import { checkMetaPage } from "./connect-page";

const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body });
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
afterEach(() => fetchMock.mockReset());

describe("checkMetaPage (CRM-META-APP-01)", () => {
  it("takes the Page's id from Meta and turns on delivery", async () => {
    fetchMock.mockResolvedValueOnce(reply({ id: "page-1", category: "Shop" })).mockResolvedValueOnce(reply({ success: true }));
    expect(await checkMetaPage("facebook_messenger", "tok")).toEqual({ ok: true, externalAccountId: "page-1", subscribed: true });
    expect(fetchMock.mock.calls[1]![0]).toContain("/me/subscribed_apps?subscribed_fields=messages");
  });

  it("uses the Instagram account linked to the Page", async () => {
    fetchMock.mockResolvedValueOnce(reply({ id: "page-1", instagram_business_account: { id: "ig-1" } })).mockResolvedValueOnce(reply({}, false));
    expect(await checkMetaPage("instagram", "tok")).toEqual({ ok: true, externalAccountId: "ig-1", subscribed: false });
  });

  it("refuses a Page with no Instagram account, a refused token and an unreachable Meta", async () => {
    fetchMock.mockResolvedValueOnce(reply({ id: "page-1" }));
    expect((await checkMetaPage("instagram", "tok")).ok).toBe(false);
    fetchMock.mockResolvedValueOnce(reply({ error: { message: "Expired", code: 190 } }, false));
    expect(await checkMetaPage("instagram", "tok")).toMatchObject({ ok: false, error: expect.stringContaining("Expired") });
    fetchMock.mockRejectedValueOnce(new Error("down"));
    expect((await checkMetaPage("instagram", "tok")).ok).toBe(false);
  });
});
