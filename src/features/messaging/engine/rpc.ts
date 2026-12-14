import type { SupabaseClient } from "@supabase/supabase-js";

import { ChatRequestError } from "@/lib/messaging/errors";

/** Calls a database function as the signed-in person. Throws the database's error as it is, so describeChatError can read it. */
export async function callRpc(client: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw error;
  return data;
}

/** Calls one of SONORA's own chat routes. A refusal becomes a ChatRequestError carrying the route's plain-words message. */
export async function callRoute<T>(
  fetcher: typeof fetch,
  path: string,
  init: { method: "GET" | "POST" | "DELETE"; body?: unknown },
): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(path, {
      method: init.method,
      headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    throw new ChatRequestError("Couldn't reach SONORA. Check your connection and try again.", 0);
  }
  type Answer = { ok?: boolean; data?: T; error?: { message?: string } } | null;
  const parsed: Answer = await response.json().then(
    (value: unknown) => value as Answer,
    () => null,
  );
  if (!response.ok || !parsed?.ok) {
    throw new ChatRequestError(parsed?.error?.message ?? "Something went wrong. Try again in a moment.", response.status);
  }
  return parsed.data as T;
}
