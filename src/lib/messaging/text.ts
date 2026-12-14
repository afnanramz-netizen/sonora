/**
 * Turning a message into pieces the screen can draw safely. Messages are plain
 * text: nothing here produces HTML, and the only thing that becomes a link is an
 * http(s) address. The screen draws each piece as a React text node or an anchor
 * with rel="noopener noreferrer", never as markup.
 */

export type MessageToken =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "link"; readonly text: string; readonly href: string }
  | { readonly type: "mention"; readonly text: string; readonly username: string };

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;
const MENTION_PATTERN = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,24})(?![A-Za-z0-9_])/g;
const TRAILING = new Set([".", ",", ";", ":", "!", "?", ")", "]", "}", "'", '"']);
const MAX_HREF_LENGTH = 2000;

/** An address worth linking, or null. Only http and https; never javascript:, data:, file: ... */
export function safeHref(candidate: string): string | null {
  if (candidate.length > MAX_HREF_LENGTH) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null; // "https://good.com@evil.com" tricks
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Takes the punctuation that ends a sentence off the end of an address: in "see
 * https://example.com/a)." the bracket and the full stop are not part of it. A
 * closing bracket stays when the address opened one (.../wiki/Thing_(band)).
 */
function trimAddress(raw: string): string {
  let end = raw.length;
  while (end > 0 && TRAILING.has(raw[end - 1]!)) {
    if (raw[end - 1] === ")") {
      const kept = raw.slice(0, end);
      if ((kept.match(/\(/g)?.length ?? 0) > (kept.match(/\)/g)?.length ?? 0) - 1) break;
    }
    end -= 1;
  }
  return raw.slice(0, end);
}

/** Splits text into links and plain text. */
function splitLinks(text: string): MessageToken[] {
  const tokens: MessageToken[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    const raw = trimAddress(match[0]);
    const href = safeHref(raw);
    if (!href) continue;
    if (start > last) tokens.push({ type: "text", text: text.slice(last, start) });
    tokens.push({ type: "link", text: raw, href });
    last = start + raw.length;
  }
  if (last < text.length) tokens.push({ type: "text", text: text.slice(last) });
  return tokens;
}

/** Splits plain text into mentions (only of people who were really mentioned) and text. */
function splitMentions(text: string, mentioned: ReadonlySet<string>): MessageToken[] {
  if (mentioned.size === 0) return [{ type: "text", text }];
  const tokens: MessageToken[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const username = match[2]!.toLowerCase();
    if (!mentioned.has(username)) continue;
    const start = (match.index ?? 0) + match[1]!.length;
    if (start > last) tokens.push({ type: "text", text: text.slice(last, start) });
    tokens.push({ type: "mention", text: `@${match[2]}`, username });
    last = start + 1 + match[2]!.length;
  }
  if (last < text.length) tokens.push({ type: "text", text: text.slice(last) });
  return tokens;
}

/**
 * @param mentionedUsernames the people the SERVER recorded as mentioned. Only those
 *        are highlighted, so typing "@someone" never highlights a stranger.
 */
export function tokenizeMessage(body: string, mentionedUsernames: readonly string[] = []): MessageToken[] {
  const mentioned = new Set(mentionedUsernames.map((name) => name.toLowerCase()));
  const tokens: MessageToken[] = [];
  for (const piece of splitLinks(body)) {
    if (piece.type === "text") tokens.push(...splitMentions(piece.text, mentioned));
    else tokens.push(piece);
  }
  return tokens;
}

/** While typing: the "@something" the caret is in, so the composer can suggest people. */
export function activeMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const match = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{0,24})$/.exec(before);
  if (!match) return null;
  const query = match[2]!;
  return { start: before.length - query.length - 1, query: query.toLowerCase() };
}

/** Replaces the "@que" being typed with "@username " and says where the caret goes. */
export function insertMention(text: string, caret: number, start: number, username: string): { text: string; caret: number } {
  const next = `${text.slice(0, start)}@${username} ${text.slice(caret)}`;
  return { text: next, caret: start + username.length + 2 };
}

/** "Ana is typing", "Ana and Ben are typing", "3 people are typing". */
export function describeTyping(names: readonly string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is typing`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing`;
  return `${names.length} people are typing`;
}

/**
 * A link to one message, for "Copy link". Always a path on this site. It carries
 * the message's number as well as its id, so opening the link can load the page of
 * history around it without asking the server anything first.
 */
export function messagePath(message: { id: string; seq: number; roomId: string | null; conversationId: string | null }): string {
  return message.roomId
    ? `/rooms/${message.roomId}?message=${message.id}&seq=${message.seq}`
    : `/messages/${message.conversationId}?message=${message.id}&seq=${message.seq}`;
}

/** Reads ?message=<id>&seq=<n> from a page's query string; null unless both are well formed. */
export function parseMessageLink(params: { get(name: string): string | null }): { id: string; seq: number } | null {
  const id = params.get("message");
  const seq = Number(params.get("seq"));
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  if (!Number.isSafeInteger(seq) || seq < 1) return null;
  return { id, seq };
}
