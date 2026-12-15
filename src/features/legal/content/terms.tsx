import type { ReactNode } from "react";

import { legalFacts } from "@/config/legal";

import { Bullets, DocLink, Fill, SupportEmail } from "../components/legal-document";

export const termsIntro =
  "These are the rules for using SONORA. By creating an account or using SONORA you agree to them. If you do not agree, please do not use SONORA.";

export const termsSections: readonly { id: string; title: string; body: ReactNode }[] = [
  {
    id: "who",
    title: "Who these terms are with",
    body: (
      <p>
        SONORA is run by <Fill value={legalFacts.operatorName} label="operator name" />, in{" "}
        <Fill value={legalFacts.governingCountry} label="country" /> (&ldquo;we&rdquo;, &ldquo;SONORA&rdquo;). &ldquo;You&rdquo; means
        the person using it. These terms work together with the <DocLink href="/privacy">Privacy Policy</DocLink>, the{" "}
        <DocLink href="/community-guidelines">Community Guidelines</DocLink> and the{" "}
        <DocLink href="/copyright">Copyright and music</DocLink> page.
      </p>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <Bullets
        items={[
          <>
            You must be at least <Fill value={legalFacts.minimumAge} label="minimum age" /> years old.
          </>,
          "Give true information when you sign up and keep your sign-in details to yourself. You are responsible for what happens under your account.",
          "One person, one account. Do not create accounts to get around a block or a removal.",
          "Tell us at once if you think someone else is using your account.",
        ]}
      />
    ),
  },
  {
    id: "what-sonora-is",
    title: "What SONORA is, and is not",
    body: (
      <>
        <p>
          SONORA lets friends listen together in rooms, talk, share a screen and message each other. It is in <strong className="text-ink">early access</strong>:
          features can change, break or disappear, and SONORA can be unavailable. The page{" "}
          <DocLink href="/status">Build status</DocLink> says what works today.
        </p>
        <p>
          <strong className="text-ink">SONORA does not provide, host, store or sell music.</strong> Music plays through YouTube&apos;s or
          Spotify&apos;s own player, under their rules (see section 5). SONORA does not own or claim to own any music licence.
        </p>
      </>
    ),
  },
  {
    id: "your-content",
    title: "What you share",
    body: (
      <Bullets
        items={[
          "What you write, upload or create stays yours. You give SONORA permission to store it, copy it as needed to run the service, and show it to the people you chose (your room, your conversation, or whoever your privacy settings allow). That permission ends when you delete the content or your account, apart from reports that keep a copy of a reported message.",
          "You are responsible for what you share. Only share what you have the right to share. Do not upload music, video or other files you do not have the right to share.",
          "Do not share what is illegal, or what the Community Guidelines do not allow.",
          "Other people can take screenshots or recordings of what you share. Think before you share something private, especially on screen share.",
        ]}
      />
    ),
  },
  {
    id: "music-services",
    title: "YouTube, Spotify and other services",
    body: (
      <>
        <Bullets
          items={[
            <>
              YouTube rooms play videos in YouTube&apos;s player. You agree to the{" "}
              <DocLink href="https://www.youtube.com/t/terms">YouTube Terms of Service</DocLink> when you use them.
            </>,
            "Spotify rooms need each listener's own Spotify Premium account and Spotify's player; nothing is played from SONORA, and listeners are not kept in sync. Spotify's own terms apply, and SONORA may only be used with it for personal, non-commercial listening.",
            "Songs can be unavailable in some countries or removed by their owners at any time. SONORA does not control that.",
            "SONORA is not affiliated with, endorsed by or sponsored by Spotify, YouTube or Google.",
          ]}
        />
      </>
    ),
  },
  {
    id: "rules",
    title: "The rules",
    body: (
      <>
        <p>You agree not to:</p>
        <Bullets
          items={[
            "harass, threaten, bully or hate on people, or share sexual content involving anyone under 18 (this is reported to the authorities);",
            "share illegal content, or content that infringes someone's copyright or other rights;",
            "spam, scam, impersonate another person, or mislead people about who you are;",
            "record other people's voice or screen without their knowledge, or share other people's private information;",
            "try to break, overload, scrape or get around the limits of SONORA, or look for other people's private data;",
            "use SONORA for anything commercial (selling, advertising, running a business) without asking first.",
          ]}
        />
        <p>The <DocLink href="/community-guidelines">Community Guidelines</DocLink> explain this in more detail.</p>
      </>
    ),
  },
  {
    id: "moderation",
    title: "Reports and what we may do",
    body: (
      <>
        <p>
          You can report a room, a person or a message from inside SONORA. A person reads every report. If someone breaks these terms
          or the guidelines, SONORA may remove content, close a room, limit what an account can do, suspend it or delete it. Where it is
          safe and legal to do so, we will tell you why. You can ask us to look again by writing to <SupportEmail />.
        </p>
        <p>Room hosts and moderators can also remove people and messages from their own rooms.</p>
      </>
    ),
  },
  {
    id: "as-is",
    title: "Early access: no promises",
    body: (
      <>
        <p>
          SONORA is provided &ldquo;as is&rdquo;, without a promise that it will always work, be secure or be free of mistakes.
          Features may change, and data can be lost: <strong className="text-ink">please keep your own copy of anything that matters</strong>{" "}
          (Settings, Account, &ldquo;Download my data&rdquo;).
        </p>
        <p>
          To the extent the law allows, SONORA is not responsible for losses that come from using it, from content other people share,
          or from the music services it connects to. Nothing in these terms limits a right you have by law that cannot be limited
          [wording to be reviewed for your country].
        </p>
      </>
    ),
  },
  {
    id: "ending",
    title: "Ending your account",
    body: (
      <p>
        You can delete your account any time in Settings, Account. It is permanent (see the{" "}
        <DocLink href="/privacy">Privacy Policy</DocLink> for exactly what is removed). SONORA may suspend or end an account that breaks
        these terms, or if SONORA closes. If that happens we will give notice where we reasonably can.
      </p>
    ),
  },
  {
    id: "changes-law",
    title: "Changes, law and contact",
    body: (
      <>
        <p>
          We may change these terms. If a change matters, SONORA will say so in the app before it applies; using SONORA after that means
          you accept the new terms.
        </p>
        <p>
          These terms are governed by the law of <Fill value={legalFacts.governingCountry} label="country" />, and disputes go to its
          courts, except where your own country&apos;s law gives you the right to go elsewhere [to be reviewed].
        </p>
        <p>
          Contact: <SupportEmail />.
        </p>
      </>
    ),
  },
];
