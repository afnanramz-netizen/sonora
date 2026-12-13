"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { Profile, Viewer } from "@/types/profile";

/**
 * Who is signed in, for the parts of the interface that are client components
 * (sidebar, top bar, forms). The server decides who the viewer is and passes
 * it in; nothing here can sign anyone in. It is a mirror of server truth, never
 * a source of it: every page and action checks the login again on the server.
 *
 * After the person edits their profile, `updateProfile` makes the new name and
 * picture show everywhere at once, while the server re-renders in the background.
 */
interface AuthContextValue {
  viewer: Viewer;
  updateProfile: (profile: Profile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ viewer, children }: { viewer: Viewer; children: ReactNode }) {
  // A fresh server render hands us a new `viewer` object. A local edit is only
  // kept while it still belongs to the viewer object it was made against.
  const [local, setLocal] = useState<{ base: Viewer; profile: Profile } | null>(null);

  const updateProfile = useCallback(
    (profile: Profile) => setLocal({ base: viewer, profile }),
    [viewer],
  );

  const value = useMemo(
    () => ({
      viewer: local && local.base === viewer ? { ...viewer, profile: local.profile } : viewer,
      updateProfile,
    }),
    [local, viewer, updateProfile],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}

/** The signed-in person. Only works inside the signed-in area, where there always is one. */
export function useViewer(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useViewer must be used inside the signed-in area.");
  return context;
}

// ---------------------------------------------------------------------------
// Cross-tab sign-out
// ---------------------------------------------------------------------------

const CHANNEL = "sonora-auth";

/** Tell the other open tabs of this browser that the person just signed out. */
export function announceSignOut() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage("signed-out");
  channel.close();
}

/**
 * Keeps tabs in step: when one tab signs out, the others re-check with the
 * server straight away (and are sent to the sign-in page) instead of showing a
 * signed-in screen that no longer works.
 */
export function AuthSync() {
  const router = useRouter();
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (event) => {
      if (event.data === "signed-out") router.refresh();
    };
    return () => channel.close();
  }, [router]);
  return null;
}
