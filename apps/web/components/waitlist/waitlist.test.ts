import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** PLATFORM-P1-21.1/21.2: what a visitor sees and can do while sign-in shows "Coming soon". */
const h = vi.hoisted(() => ({ rpc: vi.fn(), limited: vi.fn(), params: new URLSearchParams() }));
vi.mock("@cofounderai/core/db/admin", () => ({ createAdminClient: () => ({ rpc: h.rpc }) }));
vi.mock("../../lib/careers-rate-limit", () => ({ publicFormRateLimited: h.limited }));
vi.mock("@/app/(auth)/actions", () => ({ signInWithOAuthProvider: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => h.params, useRouter: () => ({}), usePathname: () => "/login" }));

const { joinWaitlist } = await import("./actions");
const { AuthForm } = await import("../auth/auth-form");
const { Hero } = await import("../marketing/hero");
const { Navbar } = await import("../marketing/navbar");
const { Footer } = await import("../marketing/footer");

const join = (email: string) => {
  const data = new FormData();
  data.set("email", email);
  return joinWaitlist(null, data);
};

beforeEach(() => {
  vi.clearAllMocks();
  h.params = new URLSearchParams();
  h.limited.mockResolvedValue(false);
  h.rpc.mockResolvedValue({ data: true, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("joinWaitlist", () => {
  it("saves a tidy address", async () => {
    expect(await join("  Asha@Example.com ")).toEqual({ joined: true });
    expect(h.rpc).toHaveBeenCalledWith("join_waitlist", { p_email: "asha@example.com" });
  });

  it("saves nothing for a bad address or too many tries", async () => {
    expect(await join("not an address")).toMatchObject({ joined: false });
    h.limited.mockResolvedValue(true);
    expect(await join("a@b.com")).toMatchObject({ joined: false, error: expect.stringContaining("Too many") });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("never says someone joined when they weren't saved", async () => {
    for (const answer of [{ data: false, error: null }, { data: null, error: { code: "XX000" } }]) {
      h.rpc.mockResolvedValue(answer);
      expect(await join("a@b.com")).toMatchObject({ joined: false });
    }
  });
});

describe("the sign-in and sign-up forms", () => {
  const html = (mode: "login" | "signup", open: boolean) =>
    renderToStaticMarkup(createElement(AuthForm, { mode, open, action: vi.fn(), providers: { google: true, azure: false, linkedin_oidc: false } }));
  const greyed = (markup: string, label: string) => new RegExp(`<button[^>]*disabled=""[^>]*>(?:(?!</button>).)*${label}`).test(markup);

  it.each([["login", "Log In"], ["signup", "Create Account"]] as const)("%s is greyed out, with the waitlist", (mode, label) => {
    const page = html(mode, false);
    expect(page).toContain("Coming soon");
    expect(page).toContain("Join the waitlist");
    expect(greyed(page, label)).toBe(true);
    expect(greyed(page, "Continue with Google")).toBe(true);
    expect(page).toContain("/login?access=1");
  });

  it.each(["access=1", "next=/platform", "next=/business"])("works for someone with access (?%s)", (query) => {
    h.params = new URLSearchParams(query);
    const page = html("login", false);
    expect(page).not.toContain("Coming soon");
    expect(greyed(page, "Log In")).toBe(false);
    expect(page).toContain("Forgot password?");
  });

  it("doesn't open sign-up with the link for people with access", () => {
    h.params = new URLSearchParams("access=1");
    expect(greyed(html("signup", false), "Create Account")).toBe(true);
  });

  it("is as before once open", () => {
    const page = html("login", true);
    expect(page).not.toMatch(/Coming soon|waitlist|access=1/);
    expect(greyed(page, "Log In")).toBe(false);
  });
});

describe("the public pages", () => {
  const page = (signInOpen: boolean) => [Navbar, Hero, Footer].map((part) => renderToStaticMarkup(createElement(part, { signInOpen }))).join("");

  it("link to neither page while closed, and give people with access a way in", () => {
    expect(page(false)).not.toMatch(/href="\/(signup|login)"/);
    expect(page(false)).toContain("Join the waitlist");
    expect(page(false)).toContain('href="/login?access=1"');
  });

  it("link to both once open", () => {
    expect(page(true)).toMatch(/href="\/signup"/);
    expect(page(true)).toMatch(/href="\/login"/);
    expect(page(true)).not.toMatch(/Coming soon|waitlist/);
  });
});
