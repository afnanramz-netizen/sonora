"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { appNav, isActivePath } from "@/config/nav";
import { cn } from "@/lib/utils/cn";

/** Bottom navigation on phones and tablets. Settings, Messages and Insights live in the top bar and menu there. */
const items = appNav.filter((item) => item.href !== "/settings" && item.href !== "/messages" && item.href !== "/insights" && item.href !== "/feed" && item.href !== "/people");

export function MobileTabBar() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="App"
      className="glass-strong fixed inset-x-3 bottom-3 z-40 rounded-full px-2 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {items.map((item) => {
          const active = isActivePath(pathname, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 rounded-full text-[11px] font-semibold transition-colors",
                  active
                    ? "bg-ink/10 text-ink"
                    : "text-ink-muted hover:text-ink",
                )}
              >
                <item.icon className={cn("size-5", active && "text-accent-text")} aria-hidden="true" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
