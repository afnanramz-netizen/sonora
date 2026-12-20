"use client";

import { Menu, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Logo } from "@/components/brand/logo";
import { useViewer } from "@/components/providers/auth-provider";
import { useCreateRoom } from "@/components/providers/create-room-provider";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { IconButton } from "@/components/ui/icon-button";
import { appNav, isActivePath } from "@/config/nav";
import { SignOutRowButton } from "@/features/auth/components/sign-out-button";
import { MessagesLink, MessagesUnreadBadge, MessagesUnreadDot } from "@/features/messaging/components/unread-badge";
import { hueFromId } from "@/lib/profiles/profile";
import { cn } from "@/lib/utils/cn";

import { NotificationsMenu } from "./notifications-menu";
import { AdminLink } from "@/features/admin/admin-link";

/**
 * Top bar of the signed-in area: a reminder that the sample rooms are
 * demo content on the left, quick actions (messages, notifications) on the right. On phones it also carries the logo and the menu that
 * reaches Settings and Profile.
 */
export function AppTopbar() {
  const pathname = usePathname();
  const { viewer } = useViewer();
  const { profile } = viewer;
  const hue = hueFromId(profile.id);
  const { openCreateRoom } = useCreateRoom();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="flex items-center gap-3 px-4 pt-4 sm:px-8 sm:pt-6">
      <div className="lg:hidden">
        <Logo />
      </div>
      <div className="hidden lg:block">
        <Badge tone="demo">Sample rooms are demo content</Badge>
      </div>

      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <Button size="sm" onClick={openCreateRoom} className="max-sm:hidden">
          <Plus className="size-4" aria-hidden="true" /> Create Room
        </Button>
        <MessagesLink />
        <NotificationsMenu />
        <ThemeToggle className="max-sm:hidden" />
        <Link
          href="/profile"
          aria-label={`Open your profile (${profile.displayName})`}
          className="hidden rounded-full sm:block"
        >
          <Avatar name={profile.displayName} hue={hue} src={profile.avatarUrl} size="md" status="online" />
        </Link>
        <IconButton label="Open menu" tone="glass" className="relative lg:hidden" onClick={() => setMenuOpen(true)}>
          <Menu className="size-5" aria-hidden="true" />
          <MessagesUnreadDot />
        </IconButton>
      </div>

      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title="Menu">
        <Link
          href="/profile"
          onClick={() => setMenuOpen(false)}
          className="glass flex items-center gap-3 rounded-card p-3"
        >
          <Avatar name={profile.displayName} hue={hue} src={profile.avatarUrl} size="lg" status="online" />
          <span className="min-w-0">
            <span className="block truncate font-bold text-ink">{profile.displayName}</span>
            <span className="block truncate text-sm text-ink-muted">@{profile.username}</span>
          </span>
        </Link>
        <nav aria-label="Menu" className="mt-4 flex flex-col gap-1">
          {appNav.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-13 items-center gap-4 rounded-card px-4 text-base font-semibold transition-colors",
                  active ? "bg-ink/10 text-ink" : "text-ink-muted hover:bg-ink/5 hover:text-ink",
                )}
              >
                <item.icon className="size-5" aria-hidden="true" />
                {item.label}
                {item.href === "/messages" ? <MessagesUnreadBadge className="ml-auto" /> : null}
              </Link>
            );
          })}
          <AdminLink onClick={() => setMenuOpen(false)} className="flex h-13 items-center gap-4 rounded-card px-4 text-base font-semibold text-ink-muted transition-colors hover:bg-ink/5 hover:text-ink" iconClassName="size-5" />
        </nav>
        <div className="mt-auto space-y-3 pt-6">
          <div className="flex items-center justify-between rounded-card border border-border px-4 py-2">
            <span className="text-sm font-semibold text-ink-muted">Theme</span>
            <ThemeToggle />
          </div>
          <Button
            fullWidth
            onClick={() => {
              setMenuOpen(false);
              openCreateRoom();
            }}
          >
            <Plus className="size-4" aria-hidden="true" /> Create Room
          </Button>
          <SignOutRowButton className="flex h-12 w-full items-center justify-center gap-3 rounded-full border border-border text-sm font-semibold text-ink-muted transition-colors hover:bg-ink/5 hover:text-ink" />
        </div>
      </Drawer>
    </header>
  );
}
