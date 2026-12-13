/**
 * Reads YouTube's `videos.list` answer (parts snippet, contentDetails, status)
 * into SONORA track results. Shared by the "most popular" chart and by the
 * Library's live lookup of liked and recently played videos, so a video looks
 * the same wherever it appears.
 */
import { z } from "zod";

import type { TrackResult } from "@/lib/music/search/types";

import { VIDEO_ID, snippetSchema, trackFromVideo } from "./search";
import { decodeHtmlEntities, parseIsoDuration } from "./text";

const videoListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: snippetSchema.nullish(),
        contentDetails: z.object({ duration: z.string().nullish() }).nullish(),
        status: z.object({ embeddable: z.boolean().nullish() }).nullish(),
      }),
    )
    // YouTube always sends this list (an empty one when nothing matches). A missing list means the
    // answer is not what was expected, which must never be read as "these videos no longer exist".
    .max(50),
});

/** Track results in YouTube's order, or null when the answer is not the expected shape. */
export function mapVideoList(json: unknown): TrackResult[] | null {
  const parsed = videoListSchema.safeParse(json);
  if (!parsed.success) return null;

  const seen = new Set<string>();
  const items: TrackResult[] = [];
  for (const entry of parsed.data.items) {
    if (!VIDEO_ID.test(entry.id) || seen.has(entry.id) || !entry.snippet) continue;
    const title = decodeHtmlEntities(entry.snippet.title).trim();
    if (title === "") continue;
    seen.add(entry.id);
    items.push(
      trackFromVideo(
        entry.id,
        {
          ...entry.snippet,
          title,
          channelTitle: entry.snippet.channelTitle ? decodeHtmlEntities(entry.snippet.channelTitle).trim() : null,
        },
        { durationMs: parseIsoDuration(entry.contentDetails?.duration), embeddable: entry.status?.embeddable ?? null },
      ),
    );
  }
  return items;
}
