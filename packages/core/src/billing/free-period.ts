/**
 * PLATFORM-P1-20.1 -- free use until 31 March 2027 (owner, 2026-12-25). Payment plans are
 * published after that, so until they are nothing in the product shows a price, sells a plan
 * or a credit pack, or limits modules by plan -- whatever payment keys or plan prices the
 * admin portal holds.
 *
 * Not tied to the clock on purpose: a price must never appear, or a charge become possible,
 * just because midnight passed. When the plans are ready, set PLANS_PUBLISHED to true and
 * update the wording listed under this story in docs/plan/09-PLATFORM-ADMIN-PORTAL-BACKLOG.md.
 */
export const PLANS_PUBLISHED: boolean = false;

export const FREE_UNTIL = "31 March 2027";
/** The one message people see (owner, 2026-12-26: subtle, never in the middle of a page): small
 * print at the bottom of a page. Only the Pricing page has it as its own text. */
export const FREE_USE_LINE = `Free to use until ${FREE_UNTIL}. Payment plans will be published after that. We'd love your feedback.`;
export const PLANS_NOT_PUBLISHED_ERROR = `There's nothing to pay: everything is free to use until ${FREE_UNTIL}. Payment plans will be published after that.`;
