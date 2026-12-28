import Link from "@cofounderai/core/navigation/link";
import { isFeatureFlagActive, listFeatureFlags } from "@cofounderai/core/admin/platform-feature-flags";
import { WAITLIST_PAGE_SIZE, listWaitlist } from "@cofounderai/core/admin/platform-waitlist";
import { PUBLIC_SIGN_IN_KEY } from "@cofounderai/core/auth/public-sign-in";
import { Button } from "@cofounderai/core/ui/button";
import { ReasonActionDialog } from "../../reason-action-dialog";
import { setPublicSignInAction } from "./actions";
import { RemoveFromWaitlist } from "./remove-button";

/** PLATFORM-P1-21.1/21.2: the switch for sign-up and sign-in, and who asked to be told. */
export default async function PlatformSignInPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const requested = Number((await searchParams).page);
  const page = Number.isInteger(requested) && requested > 0 && requested < 10_000 ? requested : 1;
  const [flags, { total, entries }] = await Promise.all([listFeatureFlags(), listWaitlist(page)]);
  const flag = flags.find((f) => f.featureKey === PUBLIC_SIGN_IN_KEY);
  const open = Boolean(flag && isFeatureFlagActive(flag));
  const lastPage = Math.max(1, Math.ceil(total / WAITLIST_PAGE_SIZE));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Sign-in &amp; Waitlist</h1>
          <p className="text-sm text-zinc-400">
            {open ? "Sign-up and sign-in are open to everyone." : "Visitors see Coming soon. Only platform admins and pilot users can sign in."}
          </p>
        </div>
        <ReasonActionDialog
          trigger={
            <Button size="sm" variant={open ? "destructive" : "default"}>
              {open ? "Show Coming soon" : "Open sign-in"}
            </Button>
          }
          title={open ? "Close sign-up and sign-in?" : "Open sign-up and sign-in?"}
          description={
            open
              ? "New sign-ups and sign-ins stop at once. People already signed in stay signed in, and platform admins and pilot users can still sign in."
              : "Anyone can create an account and sign in. People on the waitlist aren't told automatically."
          }
          confirmLabel={open ? "Show Coming soon" : "Open sign-in"}
          destructive={open}
          successMessage={open ? "Visitors now see Coming soon." : "Sign-up and sign-in are open."}
          action={setPublicSignInAction.bind(null, !open)}
        />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Waitlist ({total})</h2>
        {entries.length === 0 ? (
          <p className="rounded-2xl border border-zinc-800 p-6 text-center text-sm text-zinc-400">
            {total === 0 ? "Nobody yet. People can join while visitors see Coming soon." : "Nothing on this page."}
          </p>
        ) : (
          <ul className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <div className="min-w-0">
                  <p className="text-sm break-all text-zinc-100">{entry.email}</p>
                  <p className="text-xs text-zinc-400">
                    {new Date(entry.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
                  </p>
                </div>
                <RemoveFromWaitlist id={entry.id} email={entry.email} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {lastPage > 1 ? (
        <nav aria-label="Waitlist pages" className="flex items-center justify-between text-sm text-zinc-400">
          {page > 1 ? <Link href={`/platform/sign-in?page=${Math.min(page - 1, lastPage)}`} className="underline hover:text-zinc-100">Newer</Link> : <span />}
          <span>
            Page {page} of {lastPage}
          </span>
          {page < lastPage ? <Link href={`/platform/sign-in?page=${page + 1}`} className="underline hover:text-zinc-100">Older</Link> : <span />}
        </nav>
      ) : null}
    </div>
  );
}
