import { loadBrand } from "@cofounderai/core/brand/load";
import type { Metadata } from "next";
import { brandName } from "@cofounderai/core/lib/brand";
import { LegalDocument } from "@/components/legal/legal-document";
import { LEGAL_LAST_UPDATED } from "@/lib/legal";
import { termsIntro, termsSections } from "@/lib/legal-content";

export async function generateMetadata(): Promise<Metadata> {
  await loadBrand();
  return {
    title: "Terms of Service",
    description: `The terms that govern your use of ${brandName()}.`,
    alternates: { canonical: "/terms" },
  };
}

export default async function TermsPage() {
  await loadBrand();
  return (
    <LegalDocument
      title="Terms of Service"
      lastUpdated={LEGAL_LAST_UPDATED}
      intro={termsIntro()}
      sections={termsSections()}
    />
  );
}
