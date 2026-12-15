import type { SupabaseClient } from "@supabase/supabase-js";

import { registerDiagnostics } from "@/lib/observability/diagnostics";

import { LiveShare } from "./live-share";

export interface LiveConfig {
  readonly supabaseUrl: string;
  readonly publishableKey: string;
  /**
   * Who is signed in (the page already knows). A connection and its token are only ever
   * shared between callers with the same id, and a token that turns out to belong to
   * somebody else is refused.
   */
  readonly viewerId?: string;
}

const TOKEN_MARGIN_MS = 5 * 60_000;

export interface LiveConnection {
  readonly client: SupabaseClient;
  /** The member's current access token if one is held in memory (used to end voice as a page closes). */
  currentToken(): string | null;
  /** Leaves the channels this caller joined and lets go of the connection. Safe to call more than once. */
  close(): void;
}

type TokenAnswer = { ok: true; data: { accessToken: string; expiresAt: number; userId?: string } } | { ok: false };

/**
 * Opens ONE real connection to Supabase Realtime for private channels. Callers do not use
 * this directly: they use openLiveConnection(), which shares one of these per tab.
 *
 * SONORA keeps the session in HttpOnly cookies the page cannot read, so the
 * member's short-lived access token is fetched from /api/v1/realtime/token (same
 * site, signed in only) and held in memory, never stored. It is renewed before
 * it runs out, and two requests that arrive together make ONE fetch. The refresh
 * token never leaves the cookie.
 */
export async function createLiveConnection(config: LiveConfig): Promise<LiveConnection> {
  let cached: { token: string; expiresAt: number } | null = null;
  let inFlight: Promise<string> | null = null;

  const fetchToken = async (): Promise<string> => {
    const response = await fetch("/api/v1/realtime/token", { cache: "no-store" });
    const body = (await response.json()) as TokenAnswer;
    if (!body.ok) throw new Error("no live token");
    // The page is signed in as one person; never hand another person's token to this connection.
    if (config.viewerId && body.data.userId && body.data.userId !== config.viewerId) throw new Error("the signed-in person changed");
    cached = { token: body.data.accessToken, expiresAt: body.data.expiresAt };
    return cached.token;
  };
  const getToken = (): Promise<string> => {
    if (cached && cached.expiresAt - Date.now() > TOKEN_MARGIN_MS) return Promise.resolve(cached.token);
    inFlight ??= fetchToken().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(config.supabaseUrl, config.publishableKey, {
    accessToken: getToken,
    realtime: { params: { eventsPerSecond: 5 } },
  });
  // Hand the token over before joining, so a private channel is authorised.
  await client.realtime.setAuth(await getToken());

  let closed = false;
  return {
    client,
    currentToken: () => (cached && cached.expiresAt > Date.now() ? cached.token : null),
    close() {
      if (closed) return;
      closed = true;
      void client.removeAllChannels();
      void client.realtime.disconnect();
    },
  };
}

const shared = new LiveShare(createLiveConnection);
registerDiagnostics("live", () => shared.diagnostics());

/**
 * Takes a hold on this tab's shared live connection (opening it if nobody has yet).
 * Pair every call with one close(). See live-share.ts.
 */
export function openLiveConnection(config: LiveConfig): Promise<LiveConnection> {
  return shared.open(config);
}

/**
 * Makes sure no earlier channel with this name is still on the connection. Supabase hands back the SAME channel
 * when asked for a name it already has, even one that is shutting down, and a channel that has been joined cannot
 * take new listeners. A page or panel that is closed and opened again straight away (React does this in development,
 * and Next.js does it when a page is hidden and shown) must therefore wait for the old one to be gone before it
 * joins the channel again. Call this right before every `client.channel(topic)`.
 */
export async function dropChannel(client: SupabaseClient, topic: string): Promise<void> {
  const full = `realtime:${topic}`;
  for (const channel of client.getChannels()) {
    if (channel.topic === full) await client.removeChannel(channel);
  }
}
