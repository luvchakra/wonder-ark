import { listPilots, type PilotInvite } from "@cofounderai/core/admin/platform-pilots";
import { CreateInviteDialog } from "./create-invite-dialog";
import { SwitchOffInvite } from "./switch-off-button";

const day = (value: string) => new Date(value).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const STATUS: Record<PilotInvite["status"], string> = { on: "On", off: "Switched off", ended: "Ended", full: "Full" };

function details(invite: PilotInvite): string {
  return [
    STATUS[invite.status],
    invite.maxUses === null ? `${invite.uses} joined` : `${invite.uses} of ${invite.maxUses} joined`,
    invite.expiresAt ? `last day ${day(invite.expiresAt)}` : null,
    `made ${day(invite.createdAt)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** PLATFORM-P1-21.3: links that let people sign up while visitors see "Coming soon", and who did. */
export default async function PlatformPilotUsersPage() {
  const { invites, users, total } = await listPilots();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Pilot Users</h1>
          <p className="text-sm text-zinc-400">They can sign up and sign in while everyone else sees Coming soon.</p>
        </div>
        <CreateInviteDialog />
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">Invite links</h2>
        {invites.length === 0 ? (
          <p className="rounded-2xl border border-zinc-800 p-6 text-center text-sm text-zinc-400">No links yet. Create one to invite someone.</p>
        ) : (
          <ul className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800">
            {invites.map((invite) => (
              <li key={invite.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm break-words text-zinc-100">{invite.label}</p>
                  <p className="text-xs text-zinc-400">{details(invite)}</p>
                </div>
                {invite.status === "off" ? null : <SwitchOffInvite id={invite.id} label={invite.label} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">People who joined ({total})</h2>
        {users.length === 0 ? (
          <p className="rounded-2xl border border-zinc-800 p-6 text-center text-sm text-zinc-400">Nobody has joined with a link yet.</p>
        ) : (
          <ul className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800">
            {users.map((user) => (
              <li key={user.id} className="px-4 py-2.5">
                <p className="text-sm break-all text-zinc-100">{user.email}</p>
                <p className="text-xs break-words text-zinc-400">
                  {[user.name, user.invite, `joined ${day(user.joinedAt)}`].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        )}
        {total > users.length ? <p className="text-xs text-zinc-400">Showing the newest {users.length}.</p> : null}
      </section>
    </div>
  );
}
