"use client";

import { Disc3, User } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ProviderNotice } from "@/features/music-search/components/provider-notice";
import type { CatalogKind } from "@/lib/library/catalog-ref";
import type { CatalogResolveStatus } from "@/lib/music/catalog/types";

/**
 * Says, in plain words, why an artist or album page has nothing to show (Spotify
 * not connected, allowance used up, the item is gone) and offers the one thing
 * that can fix it. Nothing here is a raw error.
 */
export function CatalogNotice({
  kind,
  status,
  message,
  connectHref,
  onRetry,
}: {
  kind: CatalogKind;
  /** null: SONORA's own request failed (offline, signed out). */
  status: Exclude<CatalogResolveStatus, "ok"> | null;
  message: string;
  connectHref: string;
  onRetry?: () => void;
}) {
  if (status === "not_found") {
    return (
      <EmptyState
        icon={kind === "artist" ? <User className="size-6" /> : <Disc3 className="size-6" />}
        title={kind === "artist" ? "This artist is not available" : "This album is not available"}
        description={message}
        action={
          <Button href="/discover" variant="secondary" size="sm">
            Search for music
          </Button>
        }
      />
    );
  }
  return <ProviderNotice status={status ?? "failed"} message={message} connectHref={connectHref} onRetry={onRetry} />;
}
