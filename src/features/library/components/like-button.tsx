"use client";

import { Heart } from "lucide-react";
import { useEffect } from "react";

import { trackKey, type TrackRef } from "@/lib/library/track-ref";
import { cn } from "@/lib/utils/cn";

import { useLikes } from "../likes-provider";

/**
 * The heart on a song. Filled means it is in the member's Liked Songs. The state
 * is shared with every other heart for the same song, shows at once, and goes
 * back (with a message) if saving fails. Only the song's id is saved.
 */
export function LikeButton({ track, title, className }: { track: TrackRef; title: string; className?: string }) {
  const likes = useLikes();
  const { ensure } = likes;
  const key = trackKey(track);

  useEffect(() => {
    ensure([{ provider: track.provider, providerId: track.providerId }]);
  }, [ensure, track.provider, track.providerId]);

  const liked = likes.isLiked(track) === true;
  const pending = likes.isPending(track);

  return (
    <button
      type="button"
      key={key}
      aria-pressed={liked}
      aria-busy={pending}
      aria-label={liked ? `Remove ${title} from Liked Songs` : `Add ${title} to Liked Songs`}
      disabled={pending}
      onClick={() => likes.toggle(track, title)}
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-60",
        liked ? "text-danger" : "text-ink-faint hover:text-ink",
        className,
      )}
    >
      <Heart className={cn("size-[20px]", liked && "fill-current")} aria-hidden="true" />
    </button>
  );
}
