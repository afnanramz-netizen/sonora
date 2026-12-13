"use client";

import { LogOut } from "lucide-react";
import type { ReactNode } from "react";

import { announceSignOut } from "@/components/providers/auth-provider";
import { signOutAction } from "@/features/auth/actions";

/**
 * Signs the person out. It is a real form that calls a Server Action, so it
 * works even before the page's JavaScript has loaded. The server ends the
 * session and clears the cookies; the other open tabs are told as well.
 *
 * `children` is the button itself (so the sidebar, header and Settings can each
 * style it their own way); it must be a <button type="submit">.
 */
export function SignOutForm({
  children,
  everywhere = false,
  className,
}: {
  children: ReactNode;
  /** Sign out of every device, not just this browser. */
  everywhere?: boolean;
  className?: string;
}) {
  return (
    <form action={signOutAction} onSubmit={announceSignOut} className={className}>
      {everywhere ? <input type="hidden" name="scope" value="all" /> : null}
      {children}
    </form>
  );
}

/** A compact "Sign out" row for menus and the sidebar. */
export function SignOutRowButton({ className }: { className?: string }) {
  return (
    <SignOutForm>
      <button
        type="submit"
        className={
          className ??
          "flex h-12 w-full items-center gap-3 rounded-card px-4 text-sm font-semibold text-ink-muted transition-colors hover:bg-ink/5 hover:text-ink"
        }
      >
        <LogOut className="size-5" aria-hidden="true" />
        Sign out
      </button>
    </SignOutForm>
  );
}
