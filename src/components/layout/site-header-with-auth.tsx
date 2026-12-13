import { getViewer } from "@/lib/auth/session";
import { hueFromId } from "@/lib/profiles/profile";

import { SiteHeader } from "./site-header";

/** Server half of the website header: finds out who (if anyone) is signed in. */
export async function SiteHeaderWithAuth() {
  const viewer = await getViewer();
  if (!viewer) return <SiteHeader account={{ status: "signed-out" }} />;
  return (
    <SiteHeader
      account={{
        status: "signed-in",
        name: viewer.profile.displayName,
        username: viewer.profile.username,
        avatarUrl: viewer.profile.avatarUrl,
        hue: hueFromId(viewer.profile.id),
      }}
    />
  );
}
