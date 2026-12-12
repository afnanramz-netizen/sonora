import type { ReactNode } from "react";

import { AppSidebar } from "@/components/layout/app-sidebar";
import { AppTopbar } from "@/components/layout/app-topbar";
import { MobileTabBar } from "@/components/layout/mobile-tab-bar";
import { MusicPlayer } from "@/components/music/music-player";
import { PlayerProvider } from "@/components/providers/player-provider";

/**
 * The signed-in area (all demo in Phase 2): sidebar and top bar around the
 * page, the shared demo player along the bottom, and tab bar on phones.
 * There is no sign-in check yet; real accounts arrive in Phase 4.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <PlayerProvider>
      <div className="clip-x min-h-dvh lg:pl-[17rem]">
        <AppSidebar />
        <AppTopbar />
        <main id="main" className="mx-auto w-full max-w-[84rem] px-4 pt-6 pb-56 sm:px-8 lg:pb-36">
          {children}
        </main>
        <MusicPlayer />
        <MobileTabBar />
      </div>
    </PlayerProvider>
  );
}
