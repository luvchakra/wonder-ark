import { beforeAll, describe, expect, it } from "vitest";
import { isBusinessMetaVerifyToken, metaVerifyTokenFor } from "./verify-token";
import { verifyMetaSubscription } from "./verify-meta-signature";

beforeAll(() => {
  process.env.API_KEY_ENCRYPTION_SECRET = Buffer.alloc(32, 7).toString("base64");
});

describe("business verify tokens (CRM-META-APP-01)", () => {
  it("accepts only a token this deployment made for that business", () => {
    const token = metaVerifyTokenFor("biz-1");
    expect(isBusinessMetaVerifyToken(token)).toBe(true);
    expect(isBusinessMetaVerifyToken(token.replace("biz-1", "biz-2"))).toBe(false);
    for (const bad of [null, "", "biz-1", "biz-1.zz", `${token}.x`]) expect(isBusinessMetaVerifyToken(bad)).toBe(false);
  });

  it("answers Meta's handshake with it, and with no platform token set never accepts a blank one", () => {
    const params = (token: string) => new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "42" });
    expect(verifyMetaSubscription(params(metaVerifyTokenFor("biz-1")), undefined)).toEqual({ ok: true, challenge: "42" });
    expect(verifyMetaSubscription(params(""), undefined)).toEqual({ ok: false });
  });
});
