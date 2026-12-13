import { z } from "zod";

import { SEARCH_SOURCES, SEARCH_TYPES, type SearchSource } from "./types";

/** Shortest text sent to a provider. Saves YouTube's small daily allowance. */
export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 100;

/** Control characters out, runs of spaces collapsed, ends trimmed. */
export function normalizeQuery(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

/** What each provider's paging value looks like. Anything else is refused. */
const CURSOR_SHAPE: Readonly<Record<SearchSource, RegExp>> = {
  // A number: Spotify pages by offset (and refuses offsets past 1000).
  spotify: /^\d{1,3}$/,
  // YouTube's own nextPageToken.
  youtube: /^[A-Za-z0-9_-]{1,100}$/,
  // SONORA has nothing to page through yet.
  sonora: /^$/,
};

export const searchRequestSchema = z
  .object({
    q: z
      .string()
      .max(400)
      .transform(normalizeQuery)
      .pipe(
        z
          .string()
          .min(MIN_QUERY_LENGTH, `Type at least ${MIN_QUERY_LENGTH} characters.`)
          .max(MAX_QUERY_LENGTH, `Searches can be at most ${MAX_QUERY_LENGTH} characters.`),
      ),
    source: z.enum(SEARCH_SOURCES),
    type: z.enum(SEARCH_TYPES).default("track"),
    cursor: z.string().max(120).optional(),
  })
  .superRefine((value, context) => {
    if (value.cursor !== undefined && !CURSOR_SHAPE[value.source].test(value.cursor)) {
      context.addIssue({ code: "custom", path: ["cursor"], message: "That page marker is not valid." });
    }
  });

export type SearchRequest = z.infer<typeof searchRequestSchema>;

/** Reads the address' parameters without trusting any of them. */
export function parseSearchRequest(
  params: URLSearchParams,
): { ok: true; request: SearchRequest } | { ok: false; message: string } {
  const parsed = searchRequestSchema.safeParse({
    q: params.get("q") ?? "",
    source: params.get("source") ?? "",
    type: params.get("type") ?? undefined,
    cursor: params.get("cursor") ?? undefined,
  });
  if (parsed.success) return { ok: true, request: parsed.data };
  return { ok: false, message: parsed.error.issues[0]?.message ?? "That search is not valid." };
}
