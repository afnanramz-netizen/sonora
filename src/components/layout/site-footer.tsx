import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Container } from "@/components/layout/container";
import { LEGAL_PAGES } from "@/config/legal";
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
      { label: "Your dashboard", href: "/dashboard" },
    ],
  },
  {
    title: "Legal and help",
    links: LEGAL_PAGES.map((page) => ({ label: page.title, href: page.href })),
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-border">
      <Container size="wide" className="py-12">
        <div className="grid gap-10 md:grid-cols-[1.4fr_repeat(4,1fr)]">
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
          SONORA is in early access and still being tested with a small group. Accounts, rooms,
          voice, screen sharing and messages are real. Anything marked sample or demo, such as some
          cards on the landing page and Home, is made-up content. SONORA does not host or sell
          music: tracks play through each listener&apos;s own YouTube or Spotify player.
        </p>
        <p className="mt-2 text-sm text-ink-faint">© 2026 SONORA</p>
      </Container>
    </footer>
  );
}
