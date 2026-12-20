import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";

import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppTopbar } from "@/components/layout/app-topbar";
import { MobileTabBar } from "@/components/layout/mobile-tab-bar";
import { MusicPlayer } from "@/components/music/music-player";
import { AuthProvider } from "@/components/providers/auth-provider";
import { PlayerProvider } from "@/components/providers/player-provider";
import { FeatureErrorBoundary } from "@/components/shared/feature-error-boundary";
import { PageSkeleton } from "@/components/ui/skeleton";
import { LiveConfigProvider } from "@/features/live-rooms/hooks/live-config";
import { ChatProvider } from "@/features/messaging/chat-provider";
import { RoomSessionProvider } from "@/features/room-session/room-session-provider";
import { CatalogMarksProvider } from "@/features/library/catalog-marks-provider";
import { LikesProvider } from "@/features/library/likes-provider";
import { AchievementReveal } from "@/features/achievements/components/achievement-reveal";
import { PlayerChrome } from "@/features/player/components/player-chrome";
import { SonoraPlayerProvider } from "@/features/player/player-provider";
import { getSupabasePublicConfig, isSupabaseConfigured } from "@/config/env.public";
import { getChatConfig } from "@/config/env.server";
import { AdminAccessProvider } from "@/features/admin/admin-link";
import { getAdminVisitor } from "@/features/admin/guard";
import { requireViewer } from "@/lib/auth/session";

/**
 * Everything in here needs a signed-in visitor. A signed-out visitor (and a search engine) is sent to the sign-in page
 * before any of it is shown, and robots.txt asks engines to stay out; this says the same on the pages themselves, so
 * a signed-in page can never be listed, whatever the site-wide indexing switch says after launch.
 */
export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * The signed-in area: sidebar and top bar around the page, the shared demo
 * player along the bottom (SONORA's own, for Spotify and YouTube; the old demo
 * bar only appears when a demo song is pressed and nothing real is queued),
 * and the tab bar on phones.
 *
 * The room the person is in (its live connection, YouTube video and voice chat) is kept
 * going by <RoomSessionProvider>, so it carries on while they open other pages.
 *
 * Who is signed in is decided HERE, on the server, before any of it renders.
 * (src/proxy.ts already turns visitors away at the door; this is the second
 * check, so the area stays closed even if the proxy were ever misconfigured.)
 * The check reads the visitor's cookies, which Next.js only allows inside a
 * <Suspense> boundary, so the loading skeleton below is what streams first.
 */
async function SignedInShell({ children }: { children: ReactNode }) {
  const viewer = await requireViewer();
  const { url, publishableKey } = isSupabaseConfigured() ? getSupabasePublicConfig() : { url: "", publishableKey: "" };
  const { maxUploadBytes } = getChatConfig();
  // Only decides whether the "Control Room" link is drawn. The Control Room checks again itself.
  const { visitor } = await getAdminVisitor();
  return (
    <AdminAccessProvider isAdmin={visitor.kind === "admin"}>
    <AuthProvider viewer={viewer}>
      <LiveConfigProvider config={url && publishableKey ? { supabaseUrl: url, publishableKey, viewerId: viewer.profile.id } : null}>
        <ChatProvider maxFileBytes={maxUploadBytes}>
          <RoomSessionProvider>
            <PlayerProvider>
              <LikesProvider>
                <CatalogMarksProvider>
                  <SonoraPlayerProvider>
                    <div className="clip-x min-h-dvh lg:pl-[17rem]">
                      <AppSidebar />
                      <AppTopbar />
                      <main id="main" className="mx-auto w-full max-w-[84rem] px-4 pt-6 pb-56 sm:px-8 lg:pb-36">
                        {children}
                      </main>
                      <FeatureErrorBoundary name="shell.music_player">
                        <MusicPlayer />
                      </FeatureErrorBoundary>
                      <FeatureErrorBoundary name="shell.player_chrome">
                        <PlayerChrome />
                      </FeatureErrorBoundary>
                      <MobileTabBar />
                      <FeatureErrorBoundary name="shell.achievement_reveal">
                        <AchievementReveal />
                      </FeatureErrorBoundary>
                    </div>
                  </SonoraPlayerProvider>
                </CatalogMarksProvider>
              </LikesProvider>
            </PlayerProvider>
          </RoomSessionProvider>
        </ChatProvider>
      </LiveConfigProvider>
    </AuthProvider>
    </AdminAccessProvider>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="clip-x min-h-dvh lg:pl-[17rem]">
          <main id="main" className="mx-auto w-full max-w-[84rem] px-4 pt-6 sm:px-8">
            <PageSkeleton label="Opening your SONORA" />
          </main>
        </div>
      }
    >
      <SignedInShell>{children}</SignedInShell>
    </Suspense>
  );
}
