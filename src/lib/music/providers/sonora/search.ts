import { emptyPage, type ProviderSearchPage, type SearchType } from "@/lib/music/search/types";

/**
 * SONORA Music is SONORA's own future catalogue. There is no licensed audio
 * library yet, so it never returns a result, and nothing here may be played.
 * When licensed tracks exist they will be searched here, in the database, and
 * only tracks whose streaming rights are verified (src/lib/music/rights.ts)
 * will be marked playable.
 */
export function searchSonora(type: SearchType): ProviderSearchPage {
  return emptyPage(
    "sonora",
    type,
    "coming_soon",
    "SONORA Music is coming soon. SONORA does not have a licensed music library yet, so there is nothing to search here.",
  );
}
