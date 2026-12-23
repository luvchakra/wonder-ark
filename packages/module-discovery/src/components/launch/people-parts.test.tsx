/** DISC-LAUNCH-P0-02.1: one question at a time, every link tracked, and nothing claimed as posted. */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { signupCounts } from "../../lib/launch/people-stage";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../../lib/channels/drafts", () => ({}));
const { ConfirmPeople, PlaceList, PostList, SignupSummary } = await import("./people-parts");

const counts = signupCounts([{ source: "waitlist", referrer_lead_id: null, utm: { source: "whatsapp" }, created_at: "2026-12-01T00:00:00Z" }]);
const url = "https://x.test/p/w/abc";

describe("the consumer flow's screens", () => {
  it("asks to confirm with one button and says AI wrote it", () => {
    const user = { who: "Parents", goals: ["Eat well"], triggers: [], interests: ["cooking", "parenting"] } as never;
    const html = renderToStaticMarkup(<ConfirmPeople name="Meal Box" website="https://a.test" description={null} line="Fresh meals" user={user} places={[]} action={async () => null} />);
    expect((html.match(/<button\b/g) ?? []).length).toBe(1);
    expect(html).toContain("AI-generated from https://a.test");
    expect(html).toContain('value="cooking; parenting"');
  });

  it("gives each post its own link and shows who joined from it", () => {
    const html = renderToStaticMarkup(
      <PostList posts={[{ id: "1", platform: "whatsapp", body: "Join us", edited: false }, { id: "2", platform: "instagram", body: "Dinner", edited: true }]} pageUrl={url} counts={counts} editHref={(id) => `/c/${id}`} />,
    );
    expect(html).toContain(`https://wa.me/?text=${encodeURIComponent(`Join us\n\n${url}?utm_source=whatsapp`)}`);
    expect(html).toContain(`${url}?utm_source=instagram`);
    expect(html).toContain("AI-generated · 1 joined from this");
    expect(html).toContain("You post them; WonderArk never does.");
  });

  it("offers one action per place: copy a post, check an email, or write what is missing", () => {
    const place = { name: "Pune Parents", type: "community", link: "https://f.test", platform: null } as const;
    const html = renderToStaticMarkup(
      <PlaceList
        places={[{ ...place, id: "aaaaaaaa-1", kind: "post", text: "Hello all" }, { ...place, id: "bbbbbbbb-1", kind: "pitch", text: "Dear owner" }, { ...place, id: "cccccccc-1", kind: "post", text: null }]}
        pageUrl={url} counts={counts} prospectHref={(id) => `/p/${id}`} writeAction={() => async () => null}
      />,
    );
    expect(html).toContain(`${url}?utm_source=place-aaaaaaaa`);
    expect(html).toContain("Check and send");
    expect(html).toContain("Write it");
  });

  it("says when no confirmation email can go out", () => {
    const summary = (canEmail: boolean) => renderToStaticMarkup(<SignupSummary pageUrl={url} counts={counts} peopleHref="/people" canEmail={canEmail} setupHref="/setup" />);
    expect(summary(false)).toContain("Needs setup");
    expect(summary(true)).not.toContain("Needs setup");
  });
});
