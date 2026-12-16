"use client";

import { ChevronLeft, ChevronRight, RefreshCw, SearchX, UserRoundSearch } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { FormAlert } from "@/components/ui/form-alert";
import { SearchBar } from "@/components/ui/search-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { genreChoices } from "@/lib/people/present";
import { PEOPLE_QUERY_MAX, type PeoplePage } from "@/lib/people/types";

import { discoverPeopleAction } from "../actions";
import { PersonCard } from "./person-card";
import { attempt } from "@/lib/actions/attempt";

const ANY_GENRE = "Any genre";

/**
 * People you may like, and a search by name or genre. With no words and no genre it shows
 * suggestions: only people who chose to be discoverable, never anyone blocked, and each
 * with the reason they are shown. A newer request always wins over an older one.
 */
export function PeopleView({ initial, ownGenres }: { initial: PeoplePage | null; ownGenres: readonly string[] }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState<string | null>(null);
  const [genre, setGenre] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PeoplePage | null>(initial);
  const [phase, setPhase] = useState<"ready" | "loading" | "failed">(initial ? "ready" : "failed");
  const [failure, setFailure] = useState<string | null>(initial ? null : "People are not available right now.");
  const request = useRef(0);
  const first = useRef(true);
  const queryRef = useRef<string | null>(null);

  const genres = genreChoices(ownGenres);

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const trimmed = text.trim().slice(0, PEOPLE_QUERY_MAX);
    const timer = window.setTimeout(() => {
      const next = trimmed === "" ? null : trimmed;
      if (queryRef.current === next) return;
      queryRef.current = next;
      setQuery(next);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [text]);

  const load = useCallback(async (q: string | null, g: string | null, p: number) => {
    const id = ++request.current;
    setPhase("loading");
    const answer = await attempt(() => discoverPeopleAction({ query: q, genre: g, page: p }));
    if (id !== request.current) return;
    if (!answer.ok) {
      setPhase("failed");
      setFailure(answer.error.message);
      return;
    }
    setResult(answer.data);
    setFailure(null);
    setPhase("ready");
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (initial) return; // the first page came with the page
    }
    void load(query, genre, page);
    // `initial` only matters on the very first run.
  }, [query, genre, page, load, initial]);

  const searching = query !== null || genre !== null;
  const pages = result ? Math.max(1, Math.ceil(result.total / 12)) : 1;
  const changeGenre = (label: string) => {
    setPage(1);
    setGenre(label === ANY_GENRE ? null : label);
  };

  return (
    <div className="mt-8">
      <div className="flex flex-col gap-4">
        <SearchBar value={text} onChange={setText} label="Search people by name or username" placeholder="Search people by name or username..." className="w-full lg:max-w-md" />
        {genres.length > 0 ? <FilterChips label="Find people by genre" options={[ANY_GENRE, ...genres]} value={genre ?? ANY_GENRE} onChange={changeGenre} /> : null}
      </div>

      {phase === "failed" ? (
        <FormAlert tone="danger" className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{failure}</span>
            <Button size="sm" variant="secondary" onClick={() => void load(query, genre, page)}>
              <RefreshCw className="size-4" aria-hidden="true" /> Try again
            </Button>
          </div>
        </FormAlert>
      ) : null}

      <div className="mt-6" aria-busy={phase === "loading"}>
        <h2 className="text-lg font-bold text-ink">{searching ? "Results" : "People you may like"}</h2>
        {!searching ? <p className="mt-1 text-sm text-ink-muted">Shown only when there is a real reason: friends in common, shared genres, a room you are both in, shared favourite artists, or they follow you.</p> : null}

        {result === null && phase === "loading" ? (
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading people">
            {[0, 1, 2].map((n) => (
              <li key={n}>
                <Skeleton className="h-52 w-full" />
              </li>
            ))}
          </ul>
        ) : result && result.items.length > 0 ? (
          <>
            <p className="mt-3 text-sm text-ink-muted" role="status">
              {result.total} {result.total === 1 ? "person" : "people"}
              {pages > 1 ? ` · page ${page} of ${pages}` : ""}
            </p>
            <ul className={`mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3 ${phase === "loading" ? "opacity-60" : ""}`}>
              {result.items.map((person) => (
                <li key={person.id}>
                  <PersonCard person={person} />
                </li>
              ))}
            </ul>
            {pages > 1 ? (
              <nav aria-label="People pages" className="mt-8 flex items-center justify-center gap-3">
                <Button variant="secondary" size="sm" disabled={page <= 1 || phase === "loading"} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft className="size-4" aria-hidden="true" /> Previous
                </Button>
                <span className="text-sm text-ink-muted">
                  Page {page} of {pages}
                </span>
                <Button variant="secondary" size="sm" disabled={page >= pages || phase === "loading"} onClick={() => setPage((p) => p + 1)}>
                  Next <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              </nav>
            ) : null}
          </>
        ) : (
          <EmptyState
            className="mt-5"
            icon={searching ? <SearchX className="size-6" /> : <UserRoundSearch className="size-6" />}
            title={searching ? "Nobody matches" : "No suggestions yet"}
            description={
              searching
                ? "Only people who made their profile public, and your own friends, can be found. Try other words, or clear the genre."
                : ownGenres.length === 0
                  ? "Suggestions need something in common. Add your favourite genres to your profile, make friends, or join public rooms, and people will show up here with the reason."
                  : "Nobody public shares something with you yet. As more people join, make friends and join public rooms, suggestions appear here with the reason."
            }
            action={
              ownGenres.length === 0 && !searching ? (
                <Link href="/profile" className="text-sm font-semibold text-accent-text hover:underline">
                  Add your genres on your profile
                </Link>
              ) : undefined
            }
          />
        )}
      </div>
    </div>
  );
}
