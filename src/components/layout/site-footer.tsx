import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Container } from "@/components/layout/container";
import { siteConfig } from "@/config/site";

const columns = [
  {
    title: "Explore",
    links: [
      { label: "Discover", href: "/discover" },
      { label: "Rooms", href: "/rooms" },
      { label: "Friends", href: "/friends" },
      { label: "Library", href: "/library" },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Sign in", href: "/login" },
      { label: "Create account", href: "/signup" },
      { label: "Settings", href: "/settings" },
      { label: "Profile", href: "/profile" },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "Build status", href: "/status" },
      { label: "Dashboard preview", href: "/dashboard" },
    ],
  },
] as const;

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-border">
      <Container size="wide" className="py-12">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(3,1fr)]">
          <div>
            <Logo />
            <p className="mt-4 max-w-xs font-display text-2xl leading-snug text-ink">
              {siteConfig.tagline}
            </p>
          </div>
          {columns.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <h2 className="text-xs font-bold tracking-[0.2em] text-ink-faint uppercase">
                {column.title}
              </h2>
              <ul className="mt-4 space-y-3">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-sm font-medium text-ink-muted transition-colors hover:text-ink"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="chrome-line mt-10" />
        <p className="mt-6 max-w-3xl text-sm leading-6 text-ink-faint">
          SONORA is a work in progress. Accounts and profiles are real, but every room, listener,
          track, count and conversation shown is demonstration content: nothing else is live, and
          no music or voice is streamed.
        </p>
        <p className="mt-2 text-sm text-ink-faint">© 2026 SONORA preview</p>
      </Container>
    </footer>
  );
}
