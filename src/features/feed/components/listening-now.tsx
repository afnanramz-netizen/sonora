"use client";

import { Headphones } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { GlassCard } from "@/components/ui/glass-card";
import { RelativeTime } from "@/components/ui/relative-time";
import { hueFromId } from "@/lib/profiles/profile";
import type { ListeningNowEntry } from "@/lib/feed/types";

import { loadListeningNowAction } from "../actions";
import { attempt } from "@/lib/actions/attempt";

const REFRESH_MS = 45_000;

/**
 * Friends and people you follow who are listening in a PUBLIC room right now. It
 * names the room, never the song, and only people who share their activity with
 * you appear. Looks again every 45 seconds while the page is in view, and when it
 * comes back into view; a failed look simply keeps what is shown.
 */
export function ListeningNow({ initial }: { initial: ListeningNowEntry[] }) {
  const [entries, setEntries] = useState(initial);

  useEffect(() => {
    let disposed = false;
    const look = async () => {
      if (document.hidden) return;
      const result = await attempt(() => loadListeningNowAction());
      if (!disposed && result.ok) setEntries(result.data.items);
    };
    const interval = window.setInterval(() => void look(), REFRESH_MS);
    const onVisible = () => void look();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return (
    <GlassCard as="section" aria-labelledby="listening-now-heading" padded>
      <h2 id="listening-now-heading" className="flex items-center gap-2 text-lg font-bold text-ink">
        <Headphones className="size-5 text-accent-text" aria-hidden="true" /> Listening now
      </h2>
      {entries.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-ink-muted">Nobody you follow is listening in a public room right now.</p>
      ) : (
        <ul className="mt-4 space-y-3" aria-live="polite">
          {entries.map((entry) => (
            <li key={entry.user.id} className="flex items-center gap-3">
              <Link href={`/u/${entry.user.username}`} className="shrink-0" aria-label={`Open ${entry.user.displayName}'s profile`}>
                <Avatar name={entry.user.displayName} hue={hueFromId(entry.user.id)} src={entry.user.avatarUrl} size="sm" />
              </Link>
              <p className="min-w-0 text-sm leading-5 text-ink-muted">
                <Link href={`/u/${entry.user.username}`} className="font-bold text-ink hover:underline">
                  {entry.user.displayName}
                </Link>{" "}
                in{" "}
                <Link href={`/rooms/${entry.room.id}`} className="font-semibold text-ink hover:underline">
                  {entry.room.name}
                </Link>
                <span className="block text-xs text-ink-faint">
                  Since <RelativeTime iso={entry.since} />
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs leading-5 text-ink-faint">Only public rooms, and only people who share their activity with you. Private rooms never show.</p>
    </GlassCard>
  );
}
