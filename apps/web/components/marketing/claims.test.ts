import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AuthInfoPanel } from "../auth/auth-info-panel";
import { BuyCredits } from "../settings/buy-credits";
import { Faq } from "./faq";
import { Footer } from "./footer";
import { Hero } from "./hero";
import { HowItWorks } from "./how-it-works";
import { Modules } from "./modules";
import { LAUNCH_FEATURES } from "@cofounderai/core/lib/launch-features";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

/** PLATFORM-P1-17.1: the home page and the sign-up panel claim only what the app does today. */
const page = [Hero, Modules, HowItWorks, Faq, AuthInfoPanel]
  .map((section) => renderToStaticMarkup(createElement(section as ComponentType<{ signInOpen: boolean }>, { signInOpen: true })))
  .join(" ")
  .replace(/\s+/g, " ");

describe("home page claims", () => {
  it("doesn't offer payment methods that aren't switched on", () => {
    expect(page).not.toMatch(/\bUPI\b|Razorpay|Stripe|pay securely/i);
  });

  // PLATFORM-P1-20.1
  it("says it is free until 31 March 2027 and shows no plan or price", () => {
    const footer = renderToStaticMarkup(createElement(Footer, { signInOpen: true }));
    expect(footer).toContain("Free to use until 31 March 2027");
    expect(page).toContain("publish payment plans after that");
    expect(page).not.toMatch(/₹|paid plan|License exactly what you run|See plan prices/);
  });

  it("doesn't promise features that are still hidden, or channels CRM can't receive", () => {
    expect(LAUNCH_FEATURES.map((f) => f.key)).toEqual(expect.arrayContaining(["finance_einvoicing", "crm_reviews", "discovery_funding"]));
    expect(page).not.toMatch(/e-?invoic|e-?way|GSTR|Google review|investor|unified inbox|shared inbox|one inbox|every channel|SOC 2/i);
  });

  it("says WhatsApp needs setting up first, and that it doesn't file GST returns", () => {
    expect(page).toContain("takes some setting up with Meta first");
    expect(page).toContain("you or your accountant file the return");
  });

  it("says AI can send by itself when a business turns that on", () => {
    expect(page).not.toMatch(/never sends|before anything is sent|approve AI-generated outreach before/i);
    expect(page).toContain("Send automatically");
    expect(page).toContain("off to begin with");
  });
});

describe("AI credit packs", () => {
  const plans = [{ key: "starter", label: "Starter", amount_inr_paise: 100_000, credited_runs: 500 }] as never;
  const render = (available: boolean) => renderToStaticMarkup(createElement(BuyCredits, { plans, accountName: "Acme", available }));

  it("shows Buy only when payment is set up", () => {
    expect(render(true)).toContain("Buy");
    expect(render(false)).not.toContain("<button");
    expect(render(false)).toContain("aren&#x27;t on sale yet");
  });
});
