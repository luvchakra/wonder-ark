import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_SITE_NOT_SENT } from "@cofounderai/core/lib/test-site";
import { sendCrmChannelMessage } from "./channel-accounts/send-message";
import { publishGoogleBusinessProfileReviewReply } from "./reviews/google-business-profile-adapter";
import { whatsAppCloudApiAdapter } from "./whatsapp/cloud-api-adapter";

/** ARK-01: nothing leaves the test site, even for a business that connected a real account. */
describe("messages and public replies on the test site", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("are refused before any request is made", async () => {
    const whatsapp = { phoneNumberId: "1", accessToken: "t" } as Parameters<typeof whatsAppCloudApiAdapter.sendText>[0];
    expect(await whatsAppCloudApiAdapter.sendText(whatsapp, "919800000000", "hi")).toEqual({ ok: false, error: TEST_SITE_NOT_SENT });
    for (const provider of ["whatsapp_business", "instagram", "facebook_messenger"] as Parameters<typeof sendCrmChannelMessage>[0][]) {
      expect(await sendCrmChannelMessage(provider, "1", "encrypted", "2", "hi")).toEqual({ ok: false, error: TEST_SITE_NOT_SENT });
    }
    const google = { accessToken: "t", locationName: "accounts/1/locations/2" } as Parameters<typeof publishGoogleBusinessProfileReviewReply>[0];
    expect(await publishGoogleBusinessProfileReviewReply(google, "r", "Thanks")).toEqual({ ok: false, detail: TEST_SITE_NOT_SENT });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
