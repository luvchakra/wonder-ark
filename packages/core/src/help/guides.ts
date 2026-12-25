import { withBrandName } from "../lib/brand";
import { HELP_GUIDES } from "./generated/guides";
import type { HelpGuide, HelpSectionRef } from "./types";

export type { HelpGuide, HelpSection, HelpSectionRef } from "./types";
export { sectionHref } from "./types";

/** The same guide with the published platform name in every text of it (BRAND-14). */
function renamed(guide: HelpGuide): HelpGuide {
  return JSON.parse(JSON.stringify(guide), (_key, value: unknown) => (typeof value === "string" ? withBrandName(value) : value)) as HelpGuide;
}

/** Every guide, in reading order (the `NN-` prefix on its source file). */
export function listGuides(): HelpGuide[] {
  const guides = HELP_GUIDES.map(renamed);
  return guides.sort((a, b) => a.order - b.order);
}

export function getGuide(slug: string): HelpGuide | undefined {
  return listGuides().find((guide) => guide.slug === slug);
}

/** Every section across every guide, flattened, each still knowing where it came from --
 * the unit both the search box and the help assistant work in. */
export function listSections(): HelpSectionRef[] {
  return listGuides().flatMap((guide) =>
    guide.sections.map((section) => ({
      guideSlug: guide.slug,
      guideTitle: guide.title,
      sectionId: section.id,
      heading: section.heading,
      body: section.body,
    })),
  );
}

export function getSection(guideSlug: string, sectionId: string): HelpSectionRef | undefined {
  return listSections().find(
    (section) => section.guideSlug === guideSlug && section.sectionId === sectionId,
  );
}
