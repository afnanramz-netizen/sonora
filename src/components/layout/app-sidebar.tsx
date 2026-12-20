"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Logo } from "@/components/brand/logo";
import { useViewer } from "@/components/providers/auth-provider";
import { Avatar } from "@/components/ui/avatar";
import { appNav, isActivePath } from "@/config/nav";
import { AdminLink } from "@/features/admin/admin-link";
import { SignOutRowButton } from "@/features/auth/components/sign-out-button";
import { MessagesUnreadBadge } from "@/features/messaging/components/unread-badge";
import { hueFromId } from "@/lib/profiles/profile";
import { cn } from "@/lib/utils/cn";

/**
 * The desktop sidebar. It stays in place while the page scrolls, and marks the
 * current section with `aria-current` as well as with colour.
 */
export function AppSidebar() {
  const pathname = usePathname();
  const { viewer } = useViewer();
  const { profile } = viewer;

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[16.5rem] p-4 lg:block">
      <div className="glass flex h-full flex-col rounded-panel p-4">
        <div className="px-2 pt-2 pb-6">
          <Logo href="/" />
        </div>

        <nav aria-label="App" className="flex flex-1 flex-col gap-1.5">
          {appNav.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex h-12 items-center gap-3.5 rounded-control px-4 text-sm font-semibold transition-colors",
                  active
                    ? "bg-ink/10 text-ink shadow-[inset_0_1px_0_var(--glass-highlight)]"
                    : "text-ink-muted hover:bg-ink/5 hover:text-ink",
                )}
              >
                {active ? (
                  <span
                    className="absolute top-3 bottom-3 left-0 w-[3px] rounded-full bg-[image:var(--btn-bg)]"
                    aria-hidden="true"
                  />
                ) : null}
                <item.icon
                  className={cn("size-[18px]", active ? "text-accent-text" : "group-hover:text-accent-text")}
                  aria-hidden="true"
                />
                {item.label}
                {item.href === "/messages" ? <MessagesUnreadBadge className="ml-auto" /> : null}
              </Link>
            );
          })}
          <AdminLink className="group flex h-12 items-center gap-3.5 rounded-control px-4 text-sm font-semibold text-ink-muted transition-colors hover:bg-ink/5 hover:text-ink" iconClassName="size-[18px] group-hover:text-accent-text" />
        </nav>

        <div className="chrome-line my-3" />

        <Link
          href="/profile"
          className="flex items-center gap-3 rounded-control p-2 transition-colors hover:bg-ink/5"
        >
          <Avatar
            name={profile.displayName}
            hue={hueFromId(profile.id)}
            src={profile.avatarUrl}
            size="md"
            status="online"
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-ink">{profile.displayName}</span>
            <span className="block truncate text-xs text-ink-muted">@{profile.username}</span>
          </span>
        </Link>
        <SignOutRowButton className="mt-1 flex h-11 w-full items-center gap-3 rounded-control px-4 text-sm font-semibold text-ink-muted transition-colors hover:bg-ink/5 hover:text-ink" />
      </div>
    </aside>
  );
}
