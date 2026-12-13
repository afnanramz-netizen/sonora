import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { isSupabaseConfigured } from "@/config/env.public";
import { PageSkeleton } from "@/components/ui/skeleton";
import { FormAlert } from "@/components/ui/form-alert";
import { PlaylistView } from "@/features/playlists/components/playlist-view";
import { loginUrlWithNext } from "@/lib/auth/redirect";
import { getAuthUser } from "@/lib/auth/session";
import { getPlaylist } from "@/lib/playlists/db";
import { isUuid } from "@/lib/playlists/schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type PlaylistPageProps = { params: Promise<{ playlistId: string }> };

export const metadata: Metadata = { title: "Playlist" };

export default function PlaylistPage({ params }: PlaylistPageProps) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <PlaylistLoader params={params} />
    </Suspense>
  );
}

async function PlaylistLoader({ params }: PlaylistPageProps) {
  const { playlistId } = await params;
  const id = playlistId.toLowerCase();
  if (!isUuid(id)) notFound();
  if (!isSupabaseConfigured()) notFound();

  // Who is asking decides what they see, and the database enforces it again:
  // a private playlist of someone else's answers exactly like one that does not exist.
  const user = await getAuthUser();
  if (!user) redirect(loginUrlWithNext(`/playlists/${id}`));

  const db = await createSupabaseServerClient();
  const result = await getPlaylist(db, id);
  if (!result.ok) {
    return (
      <FormAlert tone={result.failure.error.code === "unavailable" ? "info" : "danger"}>
        {result.failure.error.message}
        {result.failure.error.code === "unavailable" ? (
          <>
            {" "}
            Run the file <code className="break-all">supabase/migrations/20261213210000_playlists.sql</code> in the Supabase SQL Editor, then reload this page.
          </>
        ) : null}
      </FormAlert>
    );
  }
  if (!result.data) notFound();

  return <PlaylistView playlist={result.data} />;
}
