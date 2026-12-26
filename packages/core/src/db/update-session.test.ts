/**
 * The proxy's per-request work, with the Supabase client faked out. Two things this pins
 * that the pure-function tests in middleware.test.ts cannot: the session is verified with
 * getClaims() -- a local signature check -- and not with getUser(), a round trip to the Auth
 * server, except on a button press or on arriving at sign-in; and a signed-in visitor to the marketing page
 * is redirected here, which is what lets that page prerender as static.
 */
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getClaims: vi.fn(),
  getUser: vi.fn(),
  signOut: vi.fn(),
  createServerClient: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({ createServerClient: h.createServerClient }));

const { updateSession } = await import("./middleware");

function request(path: string) {
  return new NextRequest(`https://app.example.com${path}`);
}

function signedIn(claims: Record<string, unknown> | null) {
  h.getClaims.mockResolvedValue({ data: claims ? { claims } : null, error: null });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable";
  delete process.env.PLATFORM_ADMIN_EMAILS;
  h.rpc.mockResolvedValue({ data: false, error: null });
  h.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  h.createServerClient.mockReturnValue({
    auth: { getClaims: h.getClaims, getUser: h.getUser, signOut: h.signOut },
    rpc: h.rpc,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  });
});

describe("updateSession — how the session is verified", () => {
  it("verifies the token locally with getClaims and never calls the Auth server", async () => {
    signedIn({ sub: "user-1" });

    await updateSession(request("/dashboard"));

    expect(h.getClaims).toHaveBeenCalledOnce();
    expect(h.getUser).not.toHaveBeenCalled();
  });
});

describe("updateSession — where a visitor is sent", () => {
  it("sends a signed-out visitor on a protected route to the login page", async () => {
    signedIn(null);

    const response = await updateSession(request("/dashboard"));

    expect(response.headers.get("location")).toBe("https://app.example.com/login");
  });

  it("tells the page to go to sign-in when a button is pressed after the session ended", async () => {
    signedIn(null);

    const response = await updateSession(
      new NextRequest("https://app.example.com/dashboard", { method: "POST", headers: { "next-action": "abc" } }),
    );

    // A plain redirect would re-post the action to /login and show a raw error.
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-action-redirect")).toBe("/login;push");
  });

  it("lets a signed-out visitor see the marketing page", async () => {
    signedIn(null);

    const response = await updateSession(request("/"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.status).toBe(200);
  });

  // Decided here rather than on the page so "/" has nothing to read at request time
  // and can be served as a static page from the CDN.
  it("sends a signed-in visitor on the marketing page to their dashboard", async () => {
    signedIn({ sub: "user-1" });

    const response = await updateSession(request("/"));

    expect(response.headers.get("location")).toBe("https://app.example.com/dashboard");
  });

  it.each(["/login", "/signup"])("sends a signed-in visitor on %s to their dashboard", async (path) => {
    signedIn({ sub: "user-1" });

    const response = await updateSession(request(path));

    expect(response.headers.get("location")).toBe("https://app.example.com/dashboard");
  });

  // A signed-in user changing their password still has to be able to finish the reset.
  it("leaves a signed-in visitor on the reset-password page alone", async () => {
    signedIn({ sub: "user-1" });

    const response = await updateSession(request("/reset-password"));

    expect(response.headers.get("location")).toBeNull();
  });
});

describe("updateSession — the help guides are signed-in only", () => {
  it.each(["/help", "/help/finance"])("sends a signed-out visitor on %s to sign-in, remembering the page", async (path) => {
    signedIn(null);

    const response = await updateSession(request(path));

    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe(path);
  });

  it("lets a signed-in visitor read the help guides", async () => {
    signedIn({ sub: "user-1" });

    const response = await updateSession(request("/help/finance"));

    expect(response.headers.get("location")).toBeNull();
  });

  it("sends a signed-in visitor on sign-in straight back to the help page they asked for", async () => {
    signedIn({ sub: "user-1" });

    const response = await updateSession(request("/login?next=%2Fhelp%2Ffinance"));

    expect(response.headers.get("location")).toBe("https://app.example.com/help/finance");
  });

  it("never follows a `next` that isn't a help page", async () => {
    signedIn({ sub: "user-1" });

    for (const next of ["//evil.example", "https://evil.example/help", "/dashboard/settings", "/help/../platform"]) {
      const response = await updateSession(request(`/login?next=${encodeURIComponent(next)}`));
      const location = new URL(response.headers.get("location")!);
      expect(`${location.origin}${location.pathname}`, next).toBe("https://app.example.com/dashboard");
    }
  });

  // PLATFORM-P1-10.16: "Platform admin" from an organization's address arrives signed out
  // on the main one; after sign-in the person lands on the console's front page.
  it("brings a signed-out visitor to the console back to its front page after sign-in", async () => {
    signedIn(null);

    for (const path of ["/platform", "/platform/keys"]) {
      const response = await updateSession(request(path));
      expect(response.headers.get("location"), path).toBe("https://app.example.com/login?next=%2Fplatform");
    }
  });

  it("keeps the plain sign-in redirect for other protected pages", async () => {
    signedIn(null);

    const response = await updateSession(request("/dashboard"));

    expect(response.headers.get("location")).toBe("https://app.example.com/login");
  });
});

// PLATFORM-P0-01.2: the portal's layouts redirect too, but a layout does not stop its page
// from rendering, and the rendered page used to travel in the redirect's body. The refusal
// has to happen here, before anything renders.
describe("updateSession — the platform admin portal is refused before it renders", () => {
  it("sends a signed-in person who is not a superadmin to their dashboard", async () => {
    signedIn({ sub: "user-1", email: "owner@tenant.example", aal: "aal2" });

    const response = await updateSession(request("/platform"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://app.example.com/dashboard");
    expect(h.rpc).toHaveBeenCalledWith("is_superadmin");
  });

  it("refuses every page under /platform the same way, the second-factor page included", async () => {
    signedIn({ sub: "user-1", email: "owner@tenant.example", aal: "aal1" });

    for (const path of ["/platform/health", "/platform/keys", "/platform/organizations/abc", "/platform/mfa"]) {
      const response = await updateSession(request(path));
      expect(response.headers.get("location"), path).toBe("https://app.example.com/dashboard");
    }
  });

  it("refuses when the database cannot confirm the role", async () => {
    signedIn({ sub: "user-1", email: "owner@tenant.example", aal: "aal2" });
    h.rpc.mockResolvedValue({ data: null, error: { message: "connection refused" } });

    const response = await updateSession(request("/platform"));

    expect(response.headers.get("location")).toBe("https://app.example.com/dashboard");
  });

  it("sends a superadmin who has not passed the second factor to it, and serves that page", async () => {
    h.rpc.mockResolvedValue({ data: true, error: null });
    signedIn({ sub: "admin-1", email: "admin@vendor.example", aal: "aal1" });

    const refused = await updateSession(request("/platform/audit?q=1"));
    expect(refused.headers.get("location")).toBe("https://app.example.com/platform/mfa");

    const served = await updateSession(request("/platform/mfa"));
    expect(served.headers.get("location")).toBeNull();
    expect(served.status).toBe(200);
  });

  it("serves a superadmin who has passed the second factor", async () => {
    h.rpc.mockResolvedValue({ data: true, error: null });
    signedIn({ sub: "admin-1", email: "admin@vendor.example", aal: "aal2" });

    const response = await updateSession(request("/platform/health"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.status).toBe(200);
  });

  it("accepts the bootstrap email list without asking the database, and still wants the second factor", async () => {
    process.env.PLATFORM_ADMIN_EMAILS = "Admin@Vendor.example";
    signedIn({ sub: "admin-1", email: "admin@vendor.example", aal: "aal2" });

    const served = await updateSession(request("/platform"));
    expect(served.headers.get("location")).toBeNull();
    expect(h.rpc).not.toHaveBeenCalled();

    signedIn({ sub: "admin-1", email: "admin@vendor.example", aal: "aal1" });
    const refused = await updateSession(request("/platform"));
    expect(refused.headers.get("location")).toBe("https://app.example.com/platform/mfa");
  });

  it("does not ask who is a superadmin on any other page", async () => {
    signedIn({ sub: "user-1", email: "owner@tenant.example" });

    await updateSession(request("/dashboard"));
    await updateSession(request("/platformish"));

    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe("updateSession — a session ended on another device (ARK-43)", () => {
  const press = () => updateSession(new NextRequest("https://app.example.com/dashboard", { method: "POST", headers: { "next-action": "abc" } }));
  const over = { name: "AuthSessionMissingError", status: 400 };

  it("sends the next button press to sign-in and signs the browser out", async () => {
    signedIn({ sub: "user-1" });
    h.getUser.mockResolvedValue({ data: { user: null }, error: over });
    const response = await press();
    expect(response.headers.get("x-action-redirect")).toBe("/login;push");
    expect(h.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("shows the sign-in page instead of bouncing back into the app", async () => {
    signedIn({ sub: "user-1" });
    h.getUser.mockResolvedValue({ data: { user: null }, error: { name: "AuthApiError", status: 403 } });
    const response = await updateSession(request("/login"));
    expect(response.headers.get("location")).toBeNull();
    expect(h.signOut).toHaveBeenCalledOnce();
  });

  it("lets a live session's button press through", async () => {
    signedIn({ sub: "user-1" });
    const response = await press();
    expect(response.headers.get("x-action-redirect")).toBeNull();
    expect(h.signOut).not.toHaveBeenCalled();
  });

  it("signs nobody out because the Auth server is slow, busy or down", async () => {
    signedIn({ sub: "user-1" });
    h.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: "AuthRetryableFetchError", status: 503 } });
    expect((await press()).headers.get("x-action-redirect")).toBeNull();
    h.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: "AuthApiError", status: 429 } });
    expect((await press()).headers.get("x-action-redirect")).toBeNull();
    h.getUser.mockRejectedValueOnce(new Error("offline"));
    expect((await press()).headers.get("x-action-redirect")).toBeNull();
    expect(h.signOut).not.toHaveBeenCalled();
  });
});
