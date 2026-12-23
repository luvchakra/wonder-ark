/** DISC-LAUNCH-P0-01.1: each screen asks one thing, labels what AI wrote, and counts honestly. */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
const { ConfirmProfile, LaunchSteps, approvedLine } = await import("./launch-parts");
const { WebsiteBox } = await import("./website-box");
const { LaunchRunner } = await import("./launch-runner");

const buttons = (html: string) => (html.match(/<button\b/g) ?? []).length;

describe("the guided flow's screens", () => {
  it("starts from one field and one button", () => {
    const html = renderToStaticMarkup(<WebsiteBox action={async () => null} defaultWebsite="https://acme.com" />);
    expect((html.match(/<input\b/g) ?? []).length).toBe(1);
    expect(buttons(html)).toBe(1);
    expect(html).toContain("Nothing is sent until you press Start");
  });

  it("asks to confirm the profile with one button, and says AI wrote it", () => {
    const icp = { name: "Shops", description: "Small shops", industries: ["Retail, food", "Hotels"], geographies: ["India"], roles: ["Owner"], pain_points: ["Slow stock counts"] };
    const html = renderToStaticMarkup(
      <ConfirmProfile name="Acme" website="https://acme.com" profile={{ description: "Stock software" } as never} icp={icp as never} action={async () => null} />,
    );
    expect(buttons(html)).toBe(1);
    expect(html).toContain("AI-generated from https://acme.com");
    expect(html).toContain('value="Retail, food; Hotels"');
  });

  it("waits for Continue after a reload, and shows no button while working", () => {
    const runner = (autoStart: boolean) =>
      renderToStaticMarkup(<LaunchRunner steps={[{ stage: "read", label: "Reading acme.com" }]} stage="read" autoStart={autoStart} path="/x" advance={async () => ({ more: false, stage: "customer" })} />);
    expect(runner(false)).toContain("Continue");
    expect(buttons(runner(true))).toBe(0);
  });

  it("marks one step as current, and none once running", () => {
    expect(renderToStaticMarkup(<LaunchSteps stage="choose" />)).toMatch(/aria-current="step"[^>]*>.*Companies/);
    expect(renderToStaticMarkup(<LaunchSteps stage="running" />)).not.toContain("aria-current");
  });

  it("says how many of the chosen companies can't be emailed", () => {
    expect(approvedLine([])).toBeNull();
    expect(approvedLine([{ hasEmail: true }])).toBe("1 company chosen.");
    expect(approvedLine([{ hasEmail: true }, { hasEmail: false }])).toBe("2 companies chosen. We found no email address for 1 of them, so it is left out.");
    expect(approvedLine([{ hasEmail: false }, { hasEmail: false }])).toBe("2 companies chosen. We found no email address for any of them.");
  });
});
