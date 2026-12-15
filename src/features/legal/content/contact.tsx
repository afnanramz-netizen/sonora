import Link from "next/link";
import type { ReactNode } from "react";

import { LEGAL_PAGES, legalFacts } from "@/config/legal";

import { Bullets, DocLink, Fill, SupportEmail } from "../components/legal-document";

export const contactIntro =
  "SONORA is small, and a person reads what you send. Here is how to reach us and what to use for what.";

export const contactSections: readonly { id: string; title: string; body: ReactNode }[] = [
  {
    id: "contact",
    title: "Write to us",
    body: (
      <>
        <p>
          Email: <SupportEmail />. SONORA is run by <Fill value={legalFacts.operatorName} label="operator name" /> (
          <Fill value={legalFacts.governingCountry} label="country" />). We aim to reply within a few working days; during early access
          it can take longer. For anything urgent or dangerous, contact your local emergency services, not SONORA.
        </p>
        <p>Please never send a password, a payment detail or a government ID. SONORA will never ask for one.</p>
      </>
    ),
  },
  {
    id: "report",
    title: "Reporting a person, a message or a room",
    body: (
      <>
        <p>It is quickest to report from inside SONORA, because it knows exactly which person, message or room you mean:</p>
        <Bullets
          items={[
            "A room: open the room (or its card in the room list) and choose Report.",
            "A person: open their profile and choose Report.",
            "A message: open the message's menu and choose Report.",
          ]}
        />
        <p>
          A person reads every report. The person you report is not told who reported them. If you also want to stop hearing from
          someone, block them from their profile (they are not told). More in the{" "}
          <DocLink href="/community-guidelines">Community Guidelines</DocLink>.
        </p>
      </>
    ),
  },
  {
    id: "your-data",
    title: "Your data and your account",
    body: (
      <>
        <Bullets
          items={[
            "Download everything SONORA holds about you, or delete your account, yourself in Settings, Account.",
            <>
              For any other request about your data, write to <SupportEmail /> and say what you want. See the{" "}
              <DocLink href="/privacy">Privacy Policy</DocLink>.
            </>,
          ]}
        />
      </>
    ),
  },
  {
    id: "copyright-security",
    title: "Copyright and security problems",
    body: (
      <>
        <p>
          Copyright: see <DocLink href="/copyright">Copyright and music</DocLink>. If you think you have found a security problem in
          SONORA, please write to <SupportEmail /> with the word &ldquo;security&rdquo; in the subject, describe what you saw, and do
          not share it publicly until it is fixed. Please do not access other people&apos;s data to prove a point.
        </p>
      </>
    ),
  },
  {
    id: "all-pages",
    title: "All the documents",
    body: (
      <ul className="space-y-3">
        {LEGAL_PAGES.map((page) => (
          <li key={page.href}>
            <Link href={page.href} className="font-semibold text-accent-text underline underline-offset-2">
              {page.title}
            </Link>
            <span className="block text-sm text-ink-faint">{page.summary}</span>
          </li>
        ))}
      </ul>
    ),
  },
];
