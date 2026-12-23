/** DISC-LAUNCH-P0-02.1: a sign-up keeps which shared link it came from. */
import { expect, it, vi } from "vitest";
import { readUtm } from "@cofounderai/module-discovery/lib/audience/rules";

const submit = vi.hoisted(() => vi.fn());
vi.mock("@cofounderai/module-discovery/lib/audience/signup", () => ({ submitSignup: submit }));

it("passes on the link's utm values under the names the sign-up reads", async () => {
  submit.mockResolvedValue({ status: "joined" });
  const { signupAction } = await import("../app/p/w/[token]/actions");
  await signupAction("t", { ref: null, utm: { source: "whatsapp" } }, null, new FormData());
  expect(readUtm(submit.mock.calls[0]![1].utm)).toEqual({ source: "whatsapp" });
});
