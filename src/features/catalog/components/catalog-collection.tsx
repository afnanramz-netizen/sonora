"use client";

import { Disc3, Loader2, SearchX, User } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormAlert } from "@/components/ui/form-alert";
import { describeAdded } from "@/features/library/collection-state";
import { useCatalogMarks } from "@/features/library/catalog-marks-provider";
import { ProviderNotice } from "@/features/music-search/components/provider-notice";
import { CATALOG_LABEL, type CatalogKind, type CatalogOrder } from "@/lib/library/catalog-ref";

import { matchesCatalogText, unresolvedCatalogStatuses } from "../collection-state";
import { useCatalogCollection } from "../use-catalog-collection";

import { CatalogRow, CatalogRowSkeleton } from "./catalog-row";

/**
 * The member's saved albums or followed artists: the saved ids at once, and each
 * one's live details as Spotify answers. Everything here belongs to the member
 * alone; it is SONORA's own list and never changes their Spotify account.
 */
export function CatalogCollection({
  kind,
  order,
  query,
  connectHref,
}: {
  kind: CatalogKind;
  order: CatalogOrder;
  query: string;
  connectHref: string;
}) {
  const { state, loadMore, retry, retryDetails } = useCatalogCollection({ kind, order });
  const marks = useCatalogMarks();
  const { seed } = marks;
  const label = CATALOG_LABEL[kind];

  // Everything on this list is saved / followed: tell the buttons without asking the server again.
  useEffect(() => {
    if (state.entries.length > 0) seed(kind, state.entries.map((entry) => entry.providerId), true);
  }, [kind, state.entries, seed]);

  if (state.phase === "loading") {
    return (
      <ul aria-busy="true" aria-label={`Loading your ${label.many}`} className="space-y-2.5">
        <CatalogRowSkeleton />
        <CatalogRowSkeleton />
        <CatalogRowSkeleton />
      </ul>
    );
  }

  if (state.phase === "failed") {
    if (state.storageMissing) {
      return (
        <FormAlert tone="info">
          {state.failure} Run the file <code className="break-all">supabase/migrations/20261213230000_saved_albums_followed_artists.sql</code> in the Supabase SQL Editor,
          then reload this page.
        </FormAlert>
      );
    }
    return <ProviderNotice status="failed" message={state.failure ?? "SONORA could not load your library."} onRetry={retry} />;
  }

  // One the member just removed leaves the list at once.
  const entries = state.entries.filter((entry) => marks.isMarked(kind, entry.providerId) !== false);
  const removed = state.entries.length - entries.length;
  const total = Math.max(0, state.total - removed);
  const filtering = query.trim() !== "";
  const shown = filtering ? entries.filter((entry) => matchesCatalogText(kind, state.resolved[entry.providerId], query)) : entries;

  // Nothing left to show, and nothing more to load.
  if (entries.length === 0 && !state.nextCursor) {
    return kind === "album" ? (
      <EmptyState
        icon={<Disc3 className="size-6" />}
        title="No saved albums yet"
        description="Press Save album on an album in Discover or on an artist's page, and it lands here. Only the album's Spotify id is saved; its details are read live from Spotify."
        action={<Button href="/discover">Find albums</Button>}
      />
    ) : (
      <EmptyState
        icon={<User className="size-6" />}
        title="No followed artists yet"
        description="Press Follow on an artist in Discover, and they land here. Only the artist's Spotify id is saved; their details are read live from Spotify. Following here does not change who you follow on Spotify."
        action={<Button href="/discover">Find artists</Button>}
      />
    );
  }

  const statuses = unresolvedCatalogStatuses(state);
  const needsSpotify = statuses.has("not_connected") ? "not_connected" : statuses.has("reconnect") ? "reconnect" : null;

  return (
    <div className="space-y-4">
      {needsSpotify ? (
        <ProviderNotice
          status={needsSpotify}
          message={
            needsSpotify === "reconnect"
              ? `Your Spotify connection has ended. Connect Spotify again to see your ${label.many}.`
              : `Connect your Spotify account to see the details of your ${label.many}.`
          }
          connectHref={connectHref}
        />
      ) : null}
      {statuses.has("rate_limited") || statuses.has("unavailable") ? (
        <ProviderNotice
          status={statuses.has("rate_limited") ? "rate_limited" : "unavailable"}
          message={`Some ${label.many}' details could not be loaded just now. They are still saved.`}
          onRetry={retryDetails}
        />
      ) : null}
      {statuses.has("not_allowed") ? (
        <ProviderNotice status="not_allowed" message="Spotify did not allow SONORA to read some of these. Your account may not be on the app's tester list." />
      ) : null}

      <p className="text-sm text-ink-muted" aria-live="polite">
        {filtering
          ? `${shown.length} of the ${entries.length} ${label.many} loaded so far match “${query.trim()}”. ${state.nextCursor ? `Load more ${label.many} to search the rest.` : ""}`
          : `${total} ${kind === "album" ? (total === 1 ? "saved album" : "saved albums") : total === 1 ? "followed artist" : "followed artists"}`}
      </p>

      {shown.length === 0 ? (
        <EmptyState icon={<SearchX className="size-6" />} title={`No ${label.many} match`} description={`Try a different word, or load more ${label.many}.`} />
      ) : (
        <ul className="space-y-2.5">
          {shown.map((entry) => (
            <CatalogRow
              key={entry.providerId}
              kind={kind}
              providerId={entry.providerId}
              resolved={state.resolved[entry.providerId]}
              loading={state.resolving && !state.resolved[entry.providerId]}
              note={describeAdded(entry.at, state.loadedAtMs, kind === "album" ? "Saved" : "Followed")}
            />
          ))}
        </ul>
      )}

      {state.failure ? <ProviderNotice status="failed" message={state.failure} onRetry={retry} /> : null}

      {state.nextCursor ? (
        <Button variant="secondary" onClick={() => loadMore(removed)} disabled={state.loadingMore}>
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
