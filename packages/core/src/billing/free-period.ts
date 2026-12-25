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
export const FREE_USE_TITLE = `Free to use until ${FREE_UNTIL}`;
export const FREE_USE_DETAIL =
  "Every module is free and no card is needed. We'll publish payment plans after that. Until then, use it, enjoy it and tell us what you think.";
export const PLANS_NOT_PUBLISHED_ERROR = `There's nothing to pay: everything is free to use until ${FREE_UNTIL}. Payment plans will be published after that.`;
