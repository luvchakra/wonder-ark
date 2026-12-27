import { brandName } from "@cofounderai/core/lib/brand";
import Link from "@cofounderai/core/navigation/link";
import type { AiActionState } from "@cofounderai/core/actions/ai-action-state";
import { Button } from "@cofounderai/core/ui/button";
import { Input } from "@cofounderai/core/ui/input";
import { Label } from "@cofounderai/core/ui/label";
import { ExternalLink } from "lucide-react";
import { DM_LABEL } from "../../lib/channels/reach";
import { channelTypeLabel } from "../../lib/data-sources/channels";
import type { IdealUser } from "../../lib/icp/audience";
import type { LaunchPlace } from "../../lib/launch/people";
import { POST_PLATFORM_LABEL, placeSource, trackedLink, withLink, type SignupCounts } from "../../lib/launch/people-stage";
import type { LaunchPost } from "../../lib/launch/posts";
import { AiActionForm } from "../ai/ai-action-form";
import { CopyTextButton } from "../ui/copy-text-button";
import { CopyAndOpen } from "./copy-and-open";
import { Fact } from "./launch-parts";

type FormAction = (state: AiActionState, formData: FormData) => Promise<AiActionState>;

/** "Is this right?" for people: who buys it, and the four things that decide what the sign-up
 * page says and where to look for them. */
export function ConfirmPeople({
  name,
  website,
  description,
  line,
  user,
  places,
  action,
}: {
  name: string;
  website: string;
  description: string | null;
  line: string;
  user: IdealUser;
  places: string[];
  action: FormAction;
}) {
  return (
    <section aria-labelledby="confirm-heading" className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 id="confirm-heading" className="text-base font-medium">
          Is this right?
        </h2>
        <p className="text-xs text-muted-foreground">AI-generated from {website}. Correct anything that is off.</p>
      </div>
      <dl className="flex flex-col gap-3">
        <Fact label="Who buys it">{description || user.who}</Fact>
        {user.goals.length > 0 ? <Fact label="What they want">{user.goals.slice(0, 3).join("; ")}</Fact> : null}
        {user.triggers.length > 0 ? <Fact label="When they look for it">{user.triggers.slice(0, 3).join("; ")}</Fact> : null}
      </dl>
      <AiActionForm action={action} buttonLabel="Looks right, open my sign-up page" pendingText="Opening your page..." formClassName="flex w-full flex-col gap-3" wrapperClassName="flex flex-col gap-2" buttonProps={{ className: "self-start" }}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="people-name">Name on your sign-up page</Label>
          <Input id="people-name" name="name" defaultValue={name} maxLength={120} required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="people-line">The line under it</Label>
          <Input id="people-line" name="line" defaultValue={line} maxLength={200} required />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="people-interests">What they follow</Label>
          <Input id="people-interests" name="interests" defaultValue={user.interests.join("; ")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="people-places">Where (blank for anywhere)</Label>
          <Input id="people-places" name="places" defaultValue={places.join("; ")} />
        </div>
      </AiActionForm>
    </section>
  );
}

const joined = (count: number | undefined) => (count ? `${count} joined from this` : null);

/** The page people sign up on, and how many have. */
export function SignupSummary({ pageUrl, counts, peopleHref, canEmail, setupHref }: { pageUrl: string; counts: SignupCounts; peopleHref: string; canEmail: boolean; setupHref: string }) {
  const numbers = [
    ["People joined", counts.total],
    ["In the last 7 days", counts.lastWeek],
    ["Through a friend", counts.throughFriends],
  ] as const;
  return (
    <section aria-labelledby="signup-heading" className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <h2 id="signup-heading" className="text-base font-medium">
        Your sign-up page is open
      </h2>
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
        <a href={pageUrl} target="_blank" rel="noreferrer" className="min-w-0 truncate text-sm font-medium text-primary hover:underline">
          {pageUrl}
        </a>
        <CopyTextButton text={pageUrl} label="Copy link" />
      </div>
      {canEmail ? null : (
        <p role="status" className="text-sm text-muted-foreground">
          Needs setup: people can join, but they get no confirmation email until you{" "}
          <Link href={setupHref} className="font-medium text-primary hover:underline">
            connect a mailbox
          </Link>
          .
        </p>
      )}
      <dl className="grid grid-cols-3 gap-3">
        {numbers.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse justify-end">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {counts.total > 0 ? (
        <Link href={peopleHref} className="self-start text-sm font-medium text-primary hover:underline">
          See who joined
        </Link>
      ) : null}
    </section>
  );
}

const SHARE_AT = { instagram: "https://www.instagram.com/", facebook: "https://www.facebook.com/" } as const;

function PostItem({ title, note, text, children }: { title: string; note: string | null; text: string; children: React.ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-medium break-words">{title}</h3>
        {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
      </div>
      <p className="break-words whitespace-pre-wrap">{text}</p>
      {children}
    </li>
  );
}

/** The posts to share, each ending in its own link. */
export function PostList({ posts, pageUrl, counts, editHref }: { posts: LaunchPost[]; pageUrl: string; counts: SignupCounts; editHref: (id: string) => string }) {
  return (
    <section aria-labelledby="posts-heading" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="posts-heading" className="text-base font-medium">
          Share these
        </h2>
        <p className="text-xs text-muted-foreground">You post them; {brandName()} never does. Each link shows how many people joined from it.</p>
      </div>
      <ul className="flex flex-col gap-3">
        {posts.map((post) => {
          const text = withLink(post.body, trackedLink(pageUrl, post.platform));
          const label = POST_PLATFORM_LABEL[post.platform];
          return (
            <PostItem key={post.id} title={label} note={[post.edited ? "Edited" : "AI-generated", joined(counts.bySource.get(post.platform))].filter(Boolean).join(" · ")} text={text}>
              <div className="flex flex-wrap items-center gap-4">
                {post.platform === "whatsapp" ? (
                  <Button asChild size="sm" variant="outline">
                    <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
                      Open in WhatsApp
                      <ExternalLink aria-hidden="true" />
                    </a>
                  </Button>
                ) : (
                  <CopyAndOpen text={text} href={SHARE_AT[post.platform]} label={`Copy and open ${label}`} />
                )}
                <Link href={editHref(post.id)} className="text-sm font-medium text-primary hover:underline">
                  Edit
                </Link>
              </div>
              {post.platform === "instagram" ? <p className="text-xs text-muted-foreground">Links in Instagram captions can&apos;t be tapped, so add this one to your bio too.</p> : null}
            </PostItem>
          );
        })}
      </ul>
    </section>
  );
}

const PLACE_KIND = { post: "Post for its members", dm: "Message to its owner", pitch: "Email to its owner" } as const;

/** The places the person chose: what to say there, one action each. */
export function PlaceList({
  places,
  pageUrl,
  counts,
  prospectHref,
  writeAction,
}: {
  places: LaunchPlace[];
  pageUrl: string;
  counts: SignupCounts;
  prospectHref: (id: string) => string;
  writeAction: (id: string) => FormAction;
}) {
  return (
    <section aria-labelledby="places-heading" className="flex flex-col gap-3">
      <h2 id="places-heading" className="text-base font-medium">
        Places your customers gather
      </h2>
      <ul className="flex flex-col gap-3">
        {places.map((place) => {
          const text = place.text && place.kind === "post" ? withLink(place.text, trackedLink(pageUrl, placeSource(place.id))) : place.text;
          const note = [channelTypeLabel(place.type), PLACE_KIND[place.kind], joined(counts.bySource.get(placeSource(place.id)))].filter(Boolean).join(" · ");
          return (
            <PostItem key={place.id} title={place.name} note={note} text={text ?? "Nothing is written for it yet."}>
              {text === null ? (
                <AiActionForm action={writeAction(place.id)} buttonLabel="Write it" pendingText="Writing..." buttonProps={{ variant: "outline" }} />
              ) : place.kind === "pitch" || !place.link ? (
                <Button asChild size="sm" variant="outline" className="self-start">
                  <Link href={prospectHref(place.id)}>{place.kind === "pitch" ? "Check and send" : "Open"}</Link>
                </Button>
              ) : (
                <CopyAndOpen text={text} href={place.link} label={place.platform ? `Copy and open ${DM_LABEL[place.platform]}` : "Copy and open"} />
              )}
            </PostItem>
          );
        })}
      </ul>
    </section>
  );
}
