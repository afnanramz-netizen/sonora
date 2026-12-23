"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";

import { useReleaseDialog } from "@/components/ui/use-release-dialog";
import { cn } from "@/lib/utils/cn";

import { adminSignOutAction } from "../actions";
import { AdminHeader } from "./admin-header";
import { AdminModal } from "./admin-modal";
import { AdminSidebar, type AdminIdentity } from "./admin-sidebar";
import { AdminButton } from "./primitives";

const FOLDED_KEY = "sonora:admin:sidebar";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const readFolded = () => {
  try {
    return window.localStorage.getItem(FOLDED_KEY) === "folded";
  } catch {
    return false;
  }
};
function writeFolded(folded: boolean): void {
  try {
    window.localStorage.setItem(FOLDED_KEY, folded ? "folded" : "open");
  } catch {
    // A browser that keeps nothing keeps the menu open next time.
  }
  for (const listener of [...listeners]) listener();
}

/** The frame around every signed-in Control Room page: menu, header, drawer on small screens, sign-out. */
export function AdminShell({ identity, children }: { identity: AdminIdentity; children: ReactNode }) {
  const folded = useSyncExternalStore(subscribe, readFolded, () => false);
  const [drawer, setDrawer] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const drawerRef = useRef<HTMLDialogElement>(null);
  useReleaseDialog(drawerRef);

  useEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    if (drawer && !dialog.open) dialog.showModal();
    else if (!drawer && dialog.open) dialog.close();
  }, [drawer]);

  const askToSignOut = () => {
    setDrawer(false);
    setLeaving(true);
  };

  return (
    <div data-cr-shell="" className={cn("min-h-dvh", folded ? "lg:pl-[4.5rem]" : "lg:pl-64")}>
      <aside className={cn("fixed inset-y-0 left-0 z-40 hidden border-r border-[var(--cr-line)] bg-[var(--cr-bg)] lg:block", folded ? "w-[4.5rem]" : "w-64")}>
        <AdminSidebar identity={identity} collapsed={folded} onToggleCollapsed={() => writeFolded(!folded)} onSignOut={askToSignOut} />
      </aside>

      <dialog ref={drawerRef} className="cr-drawer lg:hidden" aria-label="Menu" onClose={() => setDrawer(false)} onClick={(event) => event.target === drawerRef.current && setDrawer(false)}>
        <AdminSidebar identity={identity} onNavigate={() => setDrawer(false)} onSignOut={askToSignOut} />
      </dialog>

      <AdminHeader identity={identity} onOpenMenu={() => setDrawer(true)} onSignOut={askToSignOut} />
      <main id="main" className="mx-auto w-full max-w-[86rem] space-y-6 px-4 py-6 pb-16 sm:px-6">
        {children}
      </main>

      <AdminModal open={leaving} onClose={() => setLeaving(false)} title="Sign out of the Control Room?" description="You will need your email and password to come back. This also signs you out of SONORA in this browser.">
        <div className="flex justify-end gap-3">
          <AdminButton tone="ghost" onClick={() => setLeaving(false)}>
            Stay
          </AdminButton>
          <AdminButton tone="primary" disabled={pending} onClick={() => startTransition(() => adminSignOutAction())}>
            {pending ? "Signing out…" : "Sign out"}
          </AdminButton>
        </div>
      </AdminModal>
    </div>
  );
}
