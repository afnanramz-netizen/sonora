import { NextResponse, connection } from "next/server";

/**
 * GET /api/v1/playback/clock
 *
 * The server's clock in epoch milliseconds. Shared playback is stored as "the
 * position was X at server time T", so every device needs to know how far its
 * own clock is from the server's. The browser asks a few times, keeps the
 * answer with the shortest round trip, and works out the difference
 * (src/lib/music/sources/follow.ts). There is no official Realtime clock, so
 * SONORA keeps its own. Carries no personal data and is never cached.
 */
export async function GET() {
  // Makes sure the time is read for each request, never frozen at build time.
  await connection();
  return NextResponse.json({ serverNowMs: Date.now() }, { headers: { "Cache-Control": "no-store" } });
}
