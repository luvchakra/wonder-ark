import { describe, expect, it } from "vitest";
import { decideMemberSource, isArrivalPage, memberLanding, parseMemberSource } from "./member-source";

/** ARK-84: the shared member-source spec, section 3 (deciding) and section 7 (checks). */
const OWN = ["ark.wonderapps.biz"];
const visit = (path: string, referrer = "") => decideMemberSource({ url: `https://ark.wonderapps.biz${path}`, referrer, ownHosts: OWN });

describe("decideMemberSource", () => {
  it("takes a valid tag over the referrer, with its medium and campaign", () => {
    expect(visit("/?utm_source=youtube&utm_medium=video&utm_campaign=wa-p1", "https://www.google.com/")).toEqual({
      source: "youtube", medium: "video", campaign: "wa-p1", landing: "/",
    });
  });

  it("reads the tags Instagram and Facebook add themselves, and an unfamiliar tag as other", () => {
    expect(visit("/?utm_source=ig&utm_medium=social&utm_content=link_in_bio")).toEqual({ source: "instagram", medium: "profile", campaign: "bio", landing: "/" });
    expect(visit("/?utm_source=fb").source).toBe("facebook");
    expect(visit("/?utm_source=newsletter-x").source).toBe("other");
  });

  it.each([
    ["capitals", "YouTube"],
    ["a space", "you%20tube"],
    ["100 characters", "a".repeat(100)],
    ["an email address", "someone%40example.com"],
  ])("doesn't save a tag with %s", (_label, bad) => {
    expect(visit(`/?utm_source=${bad}&utm_medium=${bad}&utm_campaign=${bad}`)).toEqual({ source: "direct", medium: null, campaign: null, landing: "/" });
  });

  it.each([
    ["https://www.google.co.in/", "google"],
    ["android-app://com.google.android.googlequicksearchbox/", "google"],
    ["https://mail.google.com/", "email"],
    ["android-app://com.google.android.gm/", "email"],
    ["https://gemini.google.com/app", "ai"],
    ["https://chatgpt.com/", "ai"],
    ["https://www.bing.com/", "search"],
    ["https://m.youtube.com/watch?v=1", "youtube"],
    ["https://l.instagram.com/", "instagram"],
    ["https://lm.facebook.com/", "facebook"],
    ["https://lnkd.in/", "linkedin"],
    ["https://wa.me/", "whatsapp"],
    ["https://t.co/abc", "x"],
    ["https://old.reddit.com/r/india", "reddit"],
    ["https://home.wonderapps.biz/", "wonderapps"],
    ["https://netflix.com/", "other"],
  ])("reads %s as %s", (referrer, source) => {
    expect(visit("/", referrer).source).toBe(source);
  });

  it("tells the advert on wonderapps.biz from a link in another of our apps", () => {
    for (const host of ["wonderapps.biz", "www.wonderapps.biz"]) {
      expect(visit("/?utm_medium=x&utm_campaign=y", `https://${host}/home`)).toEqual({ source: "wonderapps", medium: "ad", campaign: null, landing: "/" });
    }
    expect(visit("/", "https://works.wonderapps.biz/")).toEqual({ source: "wonderapps", medium: null, campaign: null, landing: "/" });
    expect(visit("/?utm_source=wonderapps&utm_medium=ad&utm_campaign=home-forms", "https://wonderapps.biz/")).toMatchObject({ source: "wonderapps", campaign: "home-forms" });
  });

  it.each([
    "", "not a url", "https://ark.wonderapps.biz/pricing", "https://acme.ark.wonderapps.biz/", "https://accounts.google.com/",
    "https://accounts.google.co.in/", "https://abc.supabase.co/auth/v1/callback", "https://login.microsoftonline.com/", "https://checkout.stripe.com/", "https://api.razorpay.com/",
  ])("says direct for %j", (referrer) => {
    expect(visit("/", referrer).source).toBe("direct");
  });
});

describe("landing pages", () => {
  it("names public pages without ids, tokens or queries", () => {
    expect(memberLanding("/careers/3f0c")).toBe("/careers");
    expect(memberLanding("/invite/abcdefghijklmnopqrstuv")).toBe("/invite");
    expect(memberLanding("/p/w/secret-token")).toBe("other");
    expect(memberLanding("/signup/check-email")).toBe("other");
  });

  it("tells arrival pages from pages behind sign-in", () => {
    for (const path of ["/", "/signup", "/p/w/x", "/forgot-password", "/invite/x"]) expect(isArrivalPage(path)).toBe(true);
    for (const path of ["/dashboard", "/legal/accept", "/acme/crm", "/platform", "/go"]) expect(isArrivalPage(path)).toBe(false);
  });
});

describe("parseMemberSource", () => {
  it("keeps only the four known fields", () => {
    expect(parseMemberSource(JSON.stringify({ source: "x", medium: "post", campaign: null, landing: "/pricing", ip: "1.2.3.4" }))).toEqual({
      source: "x", medium: "post", campaign: null, landing: "/pricing",
    });
  });

  it("drops bad values, and everything when the source is not on the list", () => {
    expect(parseMemberSource({ source: "google", medium: "A B", campaign: "a@b.co", landing: "/p/w/token" })).toEqual({
      source: "google", medium: null, campaign: null, landing: "other",
    });
    for (const bad of [null, undefined, "", "{", "sent", 7, [], { source: "unknown" }, { source: ["x"] }, `{"source":"x","medium":"${"a".repeat(600)}"}`]) {
      expect(parseMemberSource(bad)).toBeNull();
    }
  });
});
