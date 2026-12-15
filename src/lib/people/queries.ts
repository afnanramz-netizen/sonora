import "server-only";

import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { isNotSetUp } from "@/lib/social/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { parsePeoplePage } from "./parse";
import { PEOPLE_PAGE_SIZE, type PeoplePage } from "./types";

export type PeopleLoaded = { status: "ok"; data: PeoplePage } | { status: "rate_limited" } | { status: "unavailable"; notSetUp: boolean };

/**
 * One page of people: suggestions when there are no words and no genre, otherwise a
 * search. The database decides who may be shown and why (only people who chose to be
 * discoverable, nobody blocked, always a real reason for a suggestion); this only
 * asks and checks the shape of the answer.
 */
export async function loadPeople(input: { query: string | null; genre: string | null; page: number }): Promise<PeopleLoaded> {
  if (!isSupabaseConfigured()) return { status: "unavailable", notSetUp: true };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("discover_people", {
    p_query: input.query,
    p_genre: input.genre,
    p_limit: PEOPLE_PAGE_SIZE,
    p_offset: (input.page - 1) * PEOPLE_PAGE_SIZE,
  });
  if (error) {
    return error.code === "54000" || (error.message ?? "").includes("rate_limited") ? { status: "rate_limited" } : { status: "unavailable", notSetUp: isNotSetUp(error) };
  }
  const page = parsePeoplePage(data, getSupabasePublicConfig().url);
  return page ? { status: "ok", data: page } : { status: "unavailable", notSetUp: false };
}

/** The signed-in person's own favourite genres and interests (to offer as one-tap searches). */
export async function loadOwnGenres(userId: string): Promise<string[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("profiles").select("favorite_genres, listening_interests").eq("id", userId).maybeSingle<{ favorite_genres: string[] | null; listening_interests: string[] | null }>();
  if (!data) return [];
  return [...(data.favorite_genres ?? []), ...(data.listening_interests ?? [])].filter((tag): tag is string => typeof tag === "string");
}
