import { requireSuperadmin } from "@cofounderai/core/rbac/platform-admin";

export const dynamic = "force-dynamic";

/** HUB-03: crashes on purpose, so a superadmin can check that crash emails arrive. Linked
 * from nowhere; a repeat within a week sends no second email, like any other crash. */
export default async function TestCrashPage() {
  await requireSuperadmin();
  const error = new Error("Test crash requested by a platform admin");
  error.name = "TestCrash";
  throw error;
}
