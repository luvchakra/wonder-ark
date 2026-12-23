/** DISC-LAUNCH-P0-02.1: where a consumer offering is in the flow, and where people came from. */
import { describe, expect, it } from "vitest";
import { peopleStage, signupCounts, signupLineFrom, trackedLink, withLink } from "./people-stage";

describe("peopleStage", () => {
  it("walks from an ideal user to sharing", () => {
    const facts = { hasIdealUser: true, approved: true, pageOpen: true, posts: 3 };
    expect(peopleStage({ ...facts, hasIdealUser: false })).toBe("customer");
    expect(peopleStage({ ...facts, approved: false })).toBe("confirm");
    expect(peopleStage({ ...facts, pageOpen: false })).toBe("confirm");
    expect(peopleStage({ ...facts, posts: 0 })).toBe("write");
    expect(peopleStage(facts)).toBe("share");
  });
});

describe("signupCounts", () => {
  it("counts only people who joined by themselves, by where they came from", () => {
    const lead = (over = {}) => ({ source: "waitlist" as const, referrer_lead_id: null, utm: {}, created_at: "2026-12-22T00:00:00Z", ...over });
    const counts = signupCounts(
      [lead({ utm: { source: "whatsapp" } }), lead({ utm: { source: "whatsapp" }, created_at: "2026-11-01T00:00:00Z" }), lead({ referrer_lead_id: "x" }), lead({ source: "import", utm: { source: "whatsapp" } })],
      new Date("2026-12-23T00:00:00Z"),
    );
    expect(counts).toMatchObject({ total: 3, throughFriends: 1, lastWeek: 2 });
    expect(counts.bySource.get("whatsapp")).toBe(2);
  });
});

describe("signupCounts with odd rows", () => {
  it("survives missing or unexpected marks, and counts none of them as a source", () => {
    const row = (over: object) => ({ source: "waitlist", referrer_lead_id: null, utm: {}, created_at: "2026-12-22T00:00:00Z", ...over }) as never;
    const counts = signupCounts([row({ utm: null }), row({ utm: { source: "" } }), row({ utm: { source: "__proto__" } }), row({ created_at: "not a date" })], new Date("2026-12-23T00:00:00Z"));
    expect(counts).toMatchObject({ total: 4, lastWeek: 3 });
    expect([...counts.bySource]).toEqual([["__proto__", 1]]);
    expect(signupCounts([])).toMatchObject({ total: 0, throughFriends: 0, lastWeek: 0 });
  });
});

describe("what is shared", () => {
  it("ends in the page's own link, marked with where it is shared", () => {
    expect(withLink("Join us ", trackedLink("https://x.test/p/w/abc", "place-1 2"))).toBe("Join us\n\nhttps://x.test/p/w/abc?utm_source=place-1%202");
  });
});

describe("signupLineFrom", () => {
  it("keeps whole sentences while they fit, else cuts at a word", () => {
    expect(signupLineFrom("Fresh meals. Every day.")).toBe("Fresh meals. Every day.");
    expect(signupLineFrom("Fresh meals. Delivered every single day.", 20)).toBe("Fresh meals.");
    expect(signupLineFrom("Fresh meals delivered every day", 20)).toBe("Fresh meals...");
    expect(signupLineFrom(null)).toBe("");
  });
});
