import { Headphones, TrendingUp, Users } from "lucide-react";
import Link from "next/link";

import { Avatar } from "@/components/ui/avatar";
import { hueFromId } from "@/lib/profiles/profile";
import type { RoomCommunity } from "@/lib/rooms/types";
import { cn } from "@/lib/utils/cn";

/** A room's tags as small pills. With `href`, each is a link that filters the room list. */
export function TagChips({ tags, hrefFor, className }: { tags: readonly string[]; hrefFor?: (tag: string) => string; className?: string }) {
  if (tags.length === 0) return null;
  return (
    <ul className={cn("flex flex-wrap gap-1.5", className)} aria-label="Tags">
      {tags.map((tag) => (
        <li key={tag}>
          {hrefFor ? (
            <Link href={hrefFor(tag)} className="relative z-10 inline-flex rounded-full border border-border bg-ink/5 px-2.5 py-0.5 text-xs font-semibold text-ink-muted transition-colors hover:border-accent/50 hover:text-ink">
              {tag}
            </Link>
          ) : (
            <span className="inline-flex rounded-full border border-border bg-ink/5 px-2.5 py-0.5 text-xs font-semibold text-ink-muted">{tag}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The people who run the room: the host first, then the moderators. */
export function ModeratorStrip({ moderators, className }: { moderators: RoomCommunity["moderators"]; className?: string }) {
  if (moderators.length === 0) return null;
  const mods = moderators.filter((m) => m.role === "co_host");
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <ul className="flex -space-x-2" aria-label="Host and moderators">
        {moderators.map((m) => (
          <li key={m.person.id}>
            <Avatar name={m.person.displayName} hue={hueFromId(m.person.id)} src={m.person.avatarUrl} size="xs" label={`${m.person.displayName}, ${m.role === "host" ? "host" : "moderator"}`} />
          </li>
        ))}
      </ul>
      <p className="min-w-0 truncate text-xs text-ink-muted">
        {mods.length > 0 ? `${mods.length} ${mods.length === 1 ? "moderator" : "moderators"}` : "No moderators yet"}
      </p>
    </div>
  );
}

/** How alive the room is right now: counts only, plus which of your friends are in it. */
export function ActivityIndicators({ community, className }: { community: RoomCommunity; className?: string }) {
  const { listeningNow, joinedToday, friendsHere } = community;
  const friendNames = friendsHere.people.map((p) => p.displayName);
  const more = friendsHere.count - friendNames.length;
  if (listeningNow === 0 && joinedToday === 0 && friendsHere.count === 0) return null;
  return (
    <ul className={cn("space-y-1 text-xs text-ink-muted", className)} aria-label="What is happening in this room">
      {listeningNow > 0 ? (
        <li className="flex items-center gap-1.5">
          <Headphones className="size-3.5 text-accent-text" aria-hidden="true" />
          {listeningNow} listening now
        </li>
      ) : null}
      {joinedToday > 0 ? (
        <li className="flex items-center gap-1.5">
          <TrendingUp className="size-3.5 text-accent-text" aria-hidden="true" />
          {joinedToday} joined in the last day
        </li>
      ) : null}
      {friendsHere.count > 0 ? (
        <li className="flex items-center gap-1.5">
          <Users className="size-3.5 text-accent-text" aria-hidden="true" />
          <span className="min-w-0 truncate">
            {friendNames.join(", ")}
            {more > 0 ? ` and ${more} more` : ""} {friendsHere.count === 1 ? "is" : "are"} here
          </span>
        </li>
      ) : null}
    </ul>
  );
}
