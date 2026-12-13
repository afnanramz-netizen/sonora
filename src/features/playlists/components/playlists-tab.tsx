"use client";

import { ListMusic, Plus, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormAlert } from "@/components/ui/form-alert";
import { SearchBar } from "@/components/ui/search-bar";
import { MAX_PLAYLISTS, VISIBILITY_LABEL } from "@/lib/playlists/schema";

import { useMyPlaylists } from "../use-my-playlists";
import { VisibilityIcon } from "../visibility";

import { PlaylistCover } from "./playlist-cover";
import { PlaylistFormDialog } from "./playlist-form-dialog";

const MIGRATION_FILE = "supabase/migrations/20261213210000_playlists.sql";

/** The member's own playlists, with a filter by name and a way to make a new one. */
export function PlaylistsTab() {
  const router = useRouter();
  const { state, reload } = useMyPlaylists();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  if (state.phase === "loading") {
    return (
      <ul aria-busy="true" aria-label="Loading your playlists" className="grid gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map((n) => (
          <li key={n} className="glass h-24 animate-pulse rounded-card" />
        ))}
      </ul>
    );
  }

  if (state.phase === "failed") {
    if (state.storageMissing) {
      return (
        <FormAlert tone="info">
          {state.failure} Run the file <code className="break-all">{MIGRATION_FILE}</code> in the Supabase SQL Editor, then reload this page.
        </FormAlert>
      );
    }
    return (
      <FormAlert tone="danger">
        {state.failure}{" "}
        <button type="button" onClick={reload} className="font-semibold underline underline-offset-2">
          Try again
        </button>
      </FormAlert>
    );
  }

  const text = query.trim().toLowerCase();
  const shown = text === "" ? state.items : state.items.filter((playlist) => playlist.name.toLowerCase().includes(text) || (playlist.description ?? "").toLowerCase().includes(text));
  const atLimit = state.items.length >= MAX_PLAYLISTS;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        {state.items.length > 0 ? (
          <SearchBar value={query} onChange={setQuery} label="Search your playlists" placeholder="Search your playlists..." className="w-full max-w-sm" />
        ) : null}
        <Button size="sm" onClick={() => setCreating(true)} disabled={atLimit}>
          <Plus className="size-4" aria-hidden="true" /> New playlist
        </Button>
      </div>
      {atLimit ? <p className="text-sm text-ink-muted">You have {MAX_PLAYLISTS} playlists, the most SONORA allows. Delete one to make another.</p> : null}

      {state.items.length === 0 ? (
        <EmptyState
          icon={<ListMusic className="size-6" />}
          title="No playlists yet"
          description="Make a playlist, then add songs from Spotify and YouTube to it with the playlist button on any song. Playlists are private until you share them."
          action={<Button onClick={() => setCreating(true)}>New playlist</Button>}
        />
      ) : shown.length === 0 ? (
        <EmptyState icon={<SearchX className="size-6" />} title="No playlists match" description="Try a different word." />
      ) : (
        <>
          <p className="text-sm text-ink-muted" aria-live="polite">
            {text === "" ? `${state.items.length} ${state.items.length === 1 ? "playlist" : "playlists"}` : `${shown.length} of ${state.items.length} playlists match “${query.trim()}”`}
          </p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {shown.map((playlist) => (
              <li key={playlist.id}>
                <Link
                  href={`/playlists/${playlist.id}`}
                  className="glass flex items-center gap-4 rounded-card p-3 transition-[border-color,transform] duration-200 hover:-translate-y-px hover:border-accent/60"
                >
                  <PlaylistCover id={playlist.id} className="size-16 sm:size-[4.5rem]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-ink">{playlist.name}</span>
                    <span className="mt-1 flex items-center gap-1.5 text-sm text-ink-muted">
                      <VisibilityIcon visibility={playlist.visibility} />
                      {VISIBILITY_LABEL[playlist.visibility]} · {playlist.trackCount} {playlist.trackCount === 1 ? "song" : "songs"}
                    </span>
                    {playlist.description ? <span className="mt-0.5 block truncate text-xs text-ink-faint">{playlist.description}</span> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      <PlaylistFormDialog open={creating} onClose={() => setCreating(false)} onSaved={(id) => router.push(`/playlists/${id}`)} />
    </div>
  );
}
