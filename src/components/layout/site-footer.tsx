import Link from "next/link";

import { Container } from "@/components/layout/container";
import { LEGAL_PAGES } from "@/config/legal";
import { FinaleStage } from "@/features/universe/finale/finale-stage";

const columns = [
  {
    title: "Explore",
    links: [
      { label: "Home", href: "/" },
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

/**
 * The site's footer is its final scene (redesign Stage 8): the SONORA sound sculpture with its power control and
 * the brand's closing words, then the links every footer owes its visitors. It is dark in both themes: it is the
 * universe's night. SONORA has no social accounts configured, so none are linked.
 */
export function SiteFooter() {
  return (
    <footer className="finale">
      <FinaleStage>
        <div className="finale-brand">
          <p className="finale-wordmark">SONORA</p>
          <p className="finale-tagline">The Social Sound Universe</p>
          <p className="finale-closing">Every room is a world. Every listener is a connection.</p>
        </div>
      </FinaleStage>
      <div className="finale-info">
        <Container size="wide">
          <div className="grid gap-10 sm:grid-cols-2 md:grid-cols-4">
            {columns.map((column) => (
              <nav key={column.title} aria-label={column.title}>
                <h2 className="text-xs font-bold tracking-[0.2em] text-[#8ca4b1] uppercase">{column.title}</h2>
                <ul className="mt-4 space-y-3">
                  {column.links.map((link) => (
                    <li key={link.href}>
                      <Link href={link.href} className="finale-link">
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          <div className="finale-rule" />
          <p className="mt-6 max-w-3xl text-sm leading-6 text-[#8ca4b1]">
            SONORA is in early access and still being tested with a small group. Accounts, rooms,
            voice, screen sharing and messages are real. Anything marked sample or demo, such as some
            cards on the landing page and Home, is made-up content. SONORA does not host or sell
            music: tracks play through each listener&apos;s own YouTube or Spotify player.
          </p>
          <p className="mt-2 text-sm text-[#8ca4b1]">© 2026 SONORA</p>
        </Container>
      </div>
    </footer>
  );
}
