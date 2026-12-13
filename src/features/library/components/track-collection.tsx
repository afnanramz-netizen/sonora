"use client";

import { Heart, Loader2, Music2, SearchX } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormAlert } from "@/components/ui/form-alert";
import { ProviderNotice } from "@/features/music-search/components/provider-notice";
import { ResultRowSkeleton } from "@/features/music-search/components/result-row";
import { trackKey, type LibraryProvider, type LikedOrder } from "@/lib/library/track-ref";

import { describeAdded, matchesTrackText, unresolvedStatuses, type CollectionKind } from "../collection-state";
import { useLikes } from "../likes-provider";
import { useTrackCollection } from "../use-track-collection";

import { SavedTrackRow } from "./saved-track-row";

function countLabel(kind: CollectionKind, total: number): string {
  const songs = total === 1 ? "song" : "songs";
  return kind === "liked" ? `${total} liked ${songs}` : `${total} recently played ${songs}`;
}

/**
 * One list of saved songs for the signed-in member: Liked Songs or Recently
 * Played. Shows the saved ids at once and fills in each song's live details as
 * the providers answer. Everything here belongs to the member alone.
 */
export function TrackCollection({
  kind,
  provider,
  order,
  query,
  connectHref,
}: {
  kind: CollectionKind;
  provider: LibraryProvider | null;
  order: LikedOrder;
  query: string;
  connectHref: string;
}) {
  const { state, loadMore, retry, retryDetails } = useTrackCollection({ kind, provider, order });
  const likes = useLikes();
  const { seed } = likes;

  // Everything on the Liked Songs page is liked: tell the hearts without asking the server again.
  useEffect(() => {
    if (kind === "liked" && state.entries.length > 0) seed(state.entries, true);
  }, [kind, state.entries, seed]);

  const noun = kind === "liked" ? "liked songs" : "recently played songs";

  if (state.phase === "loading") {
    return (
      <ul aria-busy="true" aria-label={`Loading your ${noun}`} className="space-y-2.5">
        <ResultRowSkeleton />
        <ResultRowSkeleton />
        <ResultRowSkeleton />
        <ResultRowSkeleton />
      </ul>
    );
  }

  if (state.phase === "failed") {
    if (state.storageMissing) {
      return (
        <FormAlert tone="info">
          {state.failure} Run the file <code className="break-all">supabase/migrations/20261213190000_liked_and_recent_tracks.sql</code> in the Supabase SQL Editor, then
          reload this page.
        </FormAlert>
      );
    }
    return <ProviderNotice status="failed" message={state.failure ?? "SONORA could not load your library."} onRetry={retry} />;
  }

  // A song the member just removed from Liked Songs leaves the list at once.
  const entries = state.entries.filter((entry) => kind !== "liked" || likes.isLiked(entry) !== false);
  const removed = state.entries.length - entries.length;
  const total = Math.max(0, state.total - removed);
  const filtering = query.trim() !== "";
  const shown = filtering ? entries.filter((entry) => matchesTrackText(state.resolved[trackKey(entry)], query)) : entries;

  // Nothing left to show, and nothing more to load.
  if (entries.length === 0 && !state.nextCursor) {
    if (kind === "liked") {
      return (
        <EmptyState
          icon={<Heart className="size-6" />}
          title={provider ? `No liked ${provider === "spotify" ? "Spotify" : "YouTube"} songs yet` : "No liked songs yet"}
          description="Press the heart on a song in Discover, and it lands here. Only the song's id is saved; its details are read live from Spotify or YouTube."
          action={<Button href="/discover">Find songs</Button>}
        />
      );
    }
    return (
      <EmptyState
        icon={<Music2 className="size-6" />}
        title="Nothing played yet"
        description="Songs you start in a SONORA listening room show up here. SONORA's own player arrives in a later phase."
        action={<Button href="/rooms">Open rooms</Button>}
      />
    );
  }

  const statuses = unresolvedStatuses(state);
  const needsSpotify = statuses.has("not_connected") ? "not_connected" : statuses.has("reconnect") ? "reconnect" : null;

  return (
    <div className="space-y-4">
      {needsSpotify ? (
        <ProviderNotice
          status={needsSpotify}
          message={
            needsSpotify === "reconnect"
              ? "Your Spotify connection has ended. Connect Spotify again to see your Spotify songs."
              : "Connect your Spotify account to see the details of your Spotify songs."
          }
          connectHref={connectHref}
        />
      ) : null}
      {statuses.has("not_configured") ? (
        <ProviderNotice status="not_configured" message="YouTube is not switched on yet, so your YouTube songs show without details. They are still saved." />
      ) : null}
      {statuses.has("rate_limited") || statuses.has("unavailable") ? (
        <ProviderNotice
          status={statuses.has("rate_limited") ? "rate_limited" : "unavailable"}
          message="Some songs' details could not be loaded just now. They are still saved."
          onRetry={retryDetails}
        />
      ) : null}
      {statuses.has("not_allowed") ? (
        <ProviderNotice status="not_allowed" message="Spotify did not allow SONORA to read some songs. Your account may not be on the app's tester list." />
      ) : null}

      <p className="text-sm text-ink-muted" aria-live="polite">
        {filtering
          ? `${shown.length} of the ${entries.length} songs loaded so far match “${query.trim()}”. ${state.nextCursor ? "Load more songs to search the rest." : ""}`
          : countLabel(kind, total)}
      </p>

      {shown.length === 0 ? (
        <EmptyState icon={<SearchX className="size-6" />} title="No songs match" description="Try a different word, or load more songs." />
      ) : (
        <ul className="space-y-2.5">
          {shown.map((entry) => (
            <SavedTrackRow
              key={trackKey(entry)}
              entry={entry}
              resolved={state.resolved[trackKey(entry)]}
              loading={state.resolving && !state.resolved[trackKey(entry)]}
              note={describeAdded(entry.at, state.loadedAtMs, kind === "liked" ? "Liked" : "Played")}
            />
          ))}
        </ul>
      )}

      {state.failure ? <ProviderNotice status="failed" message={state.failure} onRetry={retry} /> : null}

      {state.nextCursor ? (
        <Button variant="secondary" onClick={() => loadMore(kind === "liked" ? removed : 0)} disabled={state.loadingMore}>
          {state.loadingMore ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading
            </>
          ) : (
            "Load more"
          )}
        </Button>
      ) : null}
    </div>
  );
}
