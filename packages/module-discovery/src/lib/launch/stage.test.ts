/** DISC-LAUNCH-P0-01.1: where an offering is in the guided flow, from its own rows. */
import { describe, expect, it } from "vitest";
import { editedList, launchStage, resumesInLaunch, type LaunchFacts } from "./stage";

const facts = (over: Partial<LaunchFacts> = {}): LaunchFacts => ({ hasProfile: true, icpStatus: "approved", approvedCompanies: 3, campaign: null, ...over });

describe("launchStage", () => {
  it("walks from the website to a running campaign", () => {
    expect(launchStage(facts({ hasProfile: false, icpStatus: null, approvedCompanies: 0 }))).toBe("read");
    expect(launchStage(facts({ icpStatus: null, approvedCompanies: 0 }))).toBe("customer");
    expect(launchStage(facts({ icpStatus: "draft", approvedCompanies: 0 }))).toBe("confirm");
    expect(launchStage(facts({ approvedCompanies: 0 }))).toBe("choose");
    expect(launchStage(facts())).toBe("write");
    expect(launchStage(facts({ campaign: { status: "draft", written: false, audience: 3 } }))).toBe("write");
    expect(launchStage(facts({ campaign: { status: "draft", written: true, audience: 3 } }))).toBe("start");
    expect(launchStage(facts({ campaign: { status: "active", written: true, audience: 0 } }))).toBe("running");
  });

  it("goes back to choosing when nobody chosen can be emailed", () => {
    expect(launchStage(facts({ campaign: { status: "draft", written: true, audience: 0 } }))).toBe("choose");
  });

  it("never passes an unapproved ideal customer, whatever else exists", () => {
    expect(launchStage(facts({ icpStatus: "draft", campaign: { status: "draft", written: true, audience: 3 } }))).toBe("confirm");
  });
});

describe("resumesInLaunch", () => {
  it("reopens an unfinished flow and leaves a working offering on its own pages", () => {
    expect(resumesInLaunch({ website: "https://a.com", icpApproved: false, latestCampaign: null })).toBe(true);
    expect(resumesInLaunch({ website: "https://a.com", icpApproved: true, latestCampaign: "draft" })).toBe(true);
    expect(resumesInLaunch({ website: "https://a.com", icpApproved: true, latestCampaign: null })).toBe(false);
    expect(resumesInLaunch({ website: "https://a.com", icpApproved: true, latestCampaign: "active" })).toBe(false);
    expect(resumesInLaunch({ website: null, icpApproved: false, latestCampaign: null })).toBe(false);
  });
});

describe("editedList", () => {
  it("keeps an untouched list as it was stored, commas and all", () => {
    const stored = ["Banking, financial services", "Retail"];
    expect(editedList("Banking, financial services; Retail", stored)).toBe(stored);
  });
  it("splits an edited one on semicolons, else commas, without repeats", () => {
    expect(editedList("Banking, finance; Retail; retail", ["x"])).toEqual(["Banking, finance", "Retail"]);
    expect(editedList("Hotels, Cafes", ["x"])).toEqual(["Hotels", "Cafes"]);
    expect(editedList("  ", ["x"])).toEqual([]);
  });
});
