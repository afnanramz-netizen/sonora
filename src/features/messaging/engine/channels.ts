import type { SupabaseClient } from "@supabase/supabase-js";

/** Thrown inside a backend whose owner closed it while it was still connecting. Nobody needs to hear about it. */
export class ConnectionClosed extends Error {
  constructor() {
    super("The chat connection was closed before it finished opening.");
    this.name = "ConnectionClosed";
  }
}

/**
 * Makes sure no earlier channel with this name is still on the connection. Supabase hands back the SAME channel
 * when asked for a name it already has, even one that is shutting down, and a channel that has been joined cannot
 * take new listeners. A chat that is closed and opened again straight away (React does this in development, and
 * Next.js does it when a page is hidden and shown) must therefore wait for the old one to be gone.
 */
export async function dropChannel(client: SupabaseClient, topic: string): Promise<void> {
  const full = `realtime:${topic}`;
  for (const channel of client.getChannels()) {
    if (channel.topic === full) await client.removeChannel(channel);
  }
}
