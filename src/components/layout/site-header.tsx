"use client";

import { LayoutDashboard, LogOut, Menu, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { IconButton } from "@/components/ui/icon-button";
import { isActivePath, mainNav } from "@/config/nav";
import { SignOutForm } from "@/features/auth/components/sign-out-button";
import { cn } from "@/lib/utils/cn";

/** What the header knows about the visitor. "loading" is shown for a moment while the server checks. */
export type HeaderAccount =
  | { status: "loading" }
  | { status: "signed-out" }
  | {
      status: "signed-in";
      name: string;
      username: string;
      avatarUrl: string | null;
      hue: number;
    };

/**
 * Website header. Signed out it offers Sign in and Get started; signed in it
 * shows your own avatar, a way back into the app, and Sign out.
 */
export function SiteHeader({ account }: { account: HeaderAccount }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-6 sm:pt-4">
      <div className="glass-strong mx-auto flex h-16 w-full max-w-[80rem] items-center gap-3 rounded-full pr-3 pl-5 sm:pr-4 sm:pl-6">
        <Logo />

        <nav aria-label="Main" className="mx-auto hidden items-center gap-1 lg:flex">
          {mainNav.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative rounded-full px-4 py-2 text-sm font-semibold transition-colors",
                  active ? "text-ink" : "text-ink-muted hover:text-ink",
                )}
              >
                {item.label}
                {active ? (
                  <span className="chrome-line absolute inset-x-4 -bottom-0.5" aria-hidden="true" />
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          <Link
            href="/discover"
            aria-label="Search music, artists and rooms"
            title="Search"
            className="hidden size-11 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink sm:inline-flex"
          >
            <Search className="size-[18px]" aria-hidden="true" />
          </Link>
          <ThemeToggle className="max-sm:hidden" />
          {account.status === "loading" ? (
            <span
              aria-hidden="true"
              className="hidden h-10 w-44 animate-pulse rounded-full bg-ink/10 sm:block"
            />
          ) : null}
          {account.status === "signed-out" ? (
            <>
              <Button href="/login" variant="ghost" size="sm" className="max-sm:hidden">
                Sign in
              </Button>
              <Button href="/signup" size="sm" className="max-sm:hidden">
                Get started
              </Button>
            </>
          ) : null}
          {account.status === "signed-in" ? (
            <>
              <Link
                href="/profile"
                aria-label={`Open your profile (${account.name})`}
                className="hidden rounded-full lg:block"
              >
                <Avatar name={account.name} hue={account.hue} src={account.avatarUrl} size="md" />
              </Link>
              <Button href="/dashboard" size="sm" className="max-sm:hidden">
                <LayoutDashboard className="size-4" aria-hidden="true" /> Open app
              </Button>
              <SignOutForm className="max-sm:hidden">
                <IconButton label="Sign out" tone="glass" type="submit">
                  <LogOut className="size-[18px]" aria-hidden="true" />
                </IconButton>
              </SignOutForm>
            </>
          ) : null}
          <IconButton
            label="Open menu"
            tone="glass"
            className="lg:hidden"
            onClick={() => setMenuOpen(true)}
          >
            <Menu className="size-5" aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu">
        <nav aria-label="Mobile" className="flex flex-col gap-1">
          {mainNav.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-14 items-center gap-4 rounded-card px-4 text-base font-semibold transition-colors",
                  active ? "bg-ink/10 text-ink" : "text-ink-muted hover:bg-ink/5 hover:text-ink",
                )}
              >
                <item.icon className="size-5" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto space-y-3 pt-6">
          <div className="flex items-center justify-between rounded-card border border-border px-4 py-2">
            <span className="text-sm font-semibold text-ink-muted">Theme</span>
            <ThemeToggle />
          </div>
          {account.status === "signed-out" ? (
            <>
              <Button href="/login" variant="secondary" fullWidth onClick={() => setMenuOpen(false)}>
                Sign in
              </Button>
              <Button href="/signup" fullWidth onClick={() => setMenuOpen(false)}>
                Get started
              </Button>
            </>
          ) : null}
          {account.status === "signed-in" ? (
            <>
              <Button href="/dashboard" fullWidth onClick={() => setMenuOpen(false)}>
                <LayoutDashboard className="size-4" aria-hidden="true" /> Open app
              </Button>
              <SignOutForm>
                <button
                  type="submit"
                  className="flex h-12 w-full items-center justify-center gap-3 rounded-full border border-border text-sm font-semibold text-ink-muted transition-colors hover:bg-ink/5 hover:text-ink"
                >
                  <LogOut className="size-5" aria-hidden="true" /> Sign out
                </button>
              </SignOutForm>
            </>
          ) : null}
        </div>
      </Drawer>
    </header>
  );
}
