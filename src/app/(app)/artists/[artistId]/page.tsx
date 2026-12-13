import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { isSupabaseConfigured } from "@/config/env.public";
import { ArtistView } from "@/features/catalog/components/artist-view";
import { loginUrlWithNext } from "@/lib/auth/redirect";
import { getAuthUser } from "@/lib/auth/session";
import { isValidCatalogId } from "@/lib/library/catalog-ref";

type ArtistPageProps = { params: Promise<{ artistId: string }> };

export const metadata: Metadata = { title: "Artist" };

export default function ArtistPage({ params }: ArtistPageProps) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ArtistLoader params={params} />
    </Suspense>
  );
}

async function ArtistLoader({ params }: ArtistPageProps) {
  const { artistId } = await params;
  // A Spotify id is exactly 22 letters and digits; anything else is not an artist.
  if (!isValidCatalogId(artistId)) notFound();
  if (!isSupabaseConfigured()) notFound();

  const user = await getAuthUser();
  if (!user) redirect(loginUrlWithNext(`/artists/${artistId}`));

  // The artist is read in the browser from /api/v1/music/artists/<id>, which asks Spotify
  // with the member's own connection (a page cannot refresh that connection).
  return <ArtistView artistId={artistId} />;
}
