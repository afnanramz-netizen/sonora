import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { isSupabaseConfigured } from "@/config/env.public";
import { AlbumView } from "@/features/catalog/components/album-view";
import { loginUrlWithNext } from "@/lib/auth/redirect";
import { getAuthUser } from "@/lib/auth/session";
import { isValidCatalogId } from "@/lib/library/catalog-ref";

type AlbumPageProps = { params: Promise<{ albumId: string }> };

export const metadata: Metadata = { title: "Album" };

export default function AlbumPage({ params }: AlbumPageProps) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AlbumLoader params={params} />
    </Suspense>
  );
}

async function AlbumLoader({ params }: AlbumPageProps) {
  const { albumId } = await params;
  // A Spotify id is exactly 22 letters and digits; anything else is not an album.
  if (!isValidCatalogId(albumId)) notFound();
  if (!isSupabaseConfigured()) notFound();

  const user = await getAuthUser();
  if (!user) redirect(loginUrlWithNext(`/albums/${albumId}`));

  // The album itself is read in the browser from /api/v1/music/albums/<id>, which asks
  // Spotify with the member's own connection (a page cannot refresh that connection).
  return <AlbumView albumId={albumId} />;
}
