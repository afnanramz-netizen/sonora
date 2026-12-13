/**
 * Small pure helpers shared by the artist page, the album page and the Library's
 * Albums and Artists tabs.
 */

/** Adds `more` after `current`, skipping any already listed (a list can shift between pages). */
export function appendUnique<T>(current: readonly T[], more: readonly T[], keyOf: (item: T) => string): T[] {
  const seen = new Set(current.map(keyOf));
  const merged = [...current];
  for (const item of more) {
    const key = keyOf(item);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

/**
 * The cursor (an offset into the list) after `removed` items above it have been
 * taken out of the saved list: the rest of the list moved up by that many places,
 * so the next page starts that much earlier. Otherwise an item would be skipped.
 */
export function adjustOffsetCursor(cursor: string | null, removed: number): string | null {
  if (cursor === null) return null;
  const offset = Number(cursor);
  if (!Number.isInteger(offset) || offset < 0) return cursor;
  return String(Math.max(0, offset - Math.max(0, removed)));
}

/**
 * "2 May 2001" from Spotify's release date, which is a year ("2001"), a month
 * ("2001-05") or a day ("2001-05-02"). Anything else is shown as given, never guessed.
 */
export function formatReleaseDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const parts = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(raw);
  if (!parts) return raw;
  const [, year, month, day] = parts;
  const monthIndex = month ? Number(month) - 1 : null;
  if (monthIndex === null) return year!;
  if (monthIndex < 0 || monthIndex > 11) return raw;
  const monthName = MONTHS[monthIndex]!;
  if (!day) return `${monthName} ${year}`;
  const dayNumber = Number(day);
  return dayNumber >= 1 && dayNumber <= 31 ? `${dayNumber} ${monthName} ${year}` : raw;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** "1 hr 12 min" / "42 min" from song lengths, only when every song's length is known. */
export function totalLength(durationsMs: readonly (number | null)[]): string | null {
  if (durationsMs.length === 0 || durationsMs.some((value) => value === null)) return null;
  const minutes = Math.round(durationsMs.reduce<number>((sum, value) => sum + (value ?? 0), 0) / 60_000);
  if (minutes < 1) return "under 1 min";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}
