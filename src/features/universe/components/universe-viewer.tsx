import { getViewer } from "@/lib/auth/session";

import { ViewerSignal } from "./viewer-signal";

/**
 * Server half: finds out whether anyone is signed in (the same check the header makes, shared within a request)
 * and tells the universe. It reads cookies, so it must sit inside <Suspense>.
 */
export async function UniverseViewer() {
  const viewer = await getViewer();
  return <ViewerSignal universeViewer={viewer ? "member" : "guest"} />;
}
