import { loadBrand } from "@cofounderai/core/brand/load";
import type { Metadata } from "next";
import { brandName } from "@cofounderai/core/lib/brand";
import { LegalDocument } from "@/components/legal/legal-document";
import { LEGAL_LAST_UPDATED } from "@/lib/legal";
import { privacyIntro, privacySections } from "@/lib/legal-content";

export async function generateMetadata(): Promise<Metadata> {
  await loadBrand();
  return {
    title: "Privacy Policy",
    description: `How ${brandName()} collects, uses and protects personal data.`,
    alternates: { canonical: "/privacy" },
  };
}

export default async function PrivacyPage() {
  await loadBrand();
  return (
    <LegalDocument
      title="Privacy Policy"
      lastUpdated={LEGAL_LAST_UPDATED}
      intro={privacyIntro()}
      sections={privacySections()}
    />
  );
}
