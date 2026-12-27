/** Nothing is loaded in advance until someone points at the link. */
import { beforeEach, describe, expect, it, vi } from "vitest";

// One remembered value is all the component keeps, so it can be called as a plain function.
const h = vi.hoisted(() => ({ intended: undefined as boolean | undefined }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (initial: boolean) => [(h.intended ??= initial), (next: boolean) => { h.intended = next; }],
}));
vi.mock("next/link", () => ({ default: () => null }));
const { default: Link } = await import("./link");

type Shown = { props: { prefetch: boolean | null; onMouseEnter: (e: unknown) => void; onTouchStart: (e: unknown) => void } };
const show = (props: Partial<Parameters<typeof Link>[0]> = {}) => (Link({ href: "/a", children: "A", ...props }) as unknown as Shown).props;

beforeEach(() => {
  h.intended = undefined;
});

describe("Link", () => {
  it("waits for the pointer, and still tells the caller about it", () => {
    const onMouseEnter = vi.fn();
    expect(show().prefetch).toBe(false);
    show({ onMouseEnter }).onMouseEnter({});
    expect(onMouseEnter).toHaveBeenCalledOnce();
    expect(show().prefetch).toBe(null);
  });

  it("does the same for a touch", () => {
    show().onTouchStart({});
    expect(show().prefetch).toBe(null);
  });

  it("leaves the choice to a link that makes one", () => {
    show().onMouseEnter({});
    expect(show({ prefetch: false }).prefetch).toBe(false);
  });
});
