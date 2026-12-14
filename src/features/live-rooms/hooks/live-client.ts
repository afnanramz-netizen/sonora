import type { SupabaseClient } from "@supabase/supabase-js";

export interface LiveConfig {
  readonly supabaseUrl: string;
  readonly publishableKey: string;
}

const TOKEN_MARGIN_MS = 5 * 60_000;

export interface LiveConnection {
  readonly client: SupabaseClient;
  /** The member's current access token if one is held in memory (used to end voice as a page closes). */
  currentToken(): string | null;
  /** Leaves every channel and closes the connection. Safe to call more than once. */
  close(): void;
}

/**
 * Opens a connection to Supabase Realtime for private channels.
 *
 * SONORA keeps the session in HttpOnly cookies the page cannot read, so the
 * member's short-lived access token is fetched from /api/v1/realtime/token (same
 * site, signed in only) and held in memory, never stored. It is renewed before
 * it runs out. The refresh token never leaves the cookie.
 */
export async function openLiveConnection(config: LiveConfig): Promise<LiveConnection> {
  let cached: { token: string; expiresAt: number } | null = null;
  const getToken = async (): Promise<string> => {
    if (cached && cached.expiresAt - Date.now() > TOKEN_MARGIN_MS) return cached.token;
    const response = await fetch("/api/v1/realtime/token", { cache: "no-store" });
    const body = (await response.json()) as { ok: true; data: { accessToken: string; expiresAt: number } } | { ok: false };
    if (!body.ok) throw new Error("no live token");
    cached = { token: body.data.accessToken, expiresAt: body.data.expiresAt };
    return cached.token;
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
