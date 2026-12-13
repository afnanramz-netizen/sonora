/** Small text helpers for YouTube's answers. Pure, so they are easy to test. */

/**
 * YouTube's search results come with HTML entities in titles ("Tom &amp; Jerry",
 * "it&#39;s"). The page escapes text itself, so these are turned back into plain
 * characters here. Only the common named entities and numeric ones are handled.
 */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, entity: string) => {
    switch (entity) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
    }
    const code = entity.startsWith("#x") ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    if (!Number.isInteger(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return match;
    return String.fromCodePoint(code);
  });
}

/** "PT3M45S" -> 225000. Returns null for anything that is not an ISO 8601 duration (or a live stream's "P0D"). */
export function parseIsoDuration(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match;
  const total =
    Number(days ?? 0) * 86_400 + Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0);
  return total > 0 ? total * 1000 : null;
}

/** YouTube generates "<Artist> - Topic" channels for artists. That is all this says; it does not claim "official". */
export function isTopicChannel(channelTitle: string | null | undefined): boolean {
  return typeof channelTitle === "string" && /\s-\sTopic$/.test(channelTitle.trim());
}
