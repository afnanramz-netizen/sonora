import type { ReactNode } from "react";

import { legalFacts } from "@/config/legal";

import { Bullets, DocLink, Fill, SupportEmail } from "../components/legal-document";

export const privacyIntro =
  "This explains what SONORA collects about you, why, who can see it, who helps us run SONORA, how long we keep it, and how you can download or delete it. We have tried to write it in plain words.";

export const privacySections: readonly { id: string; title: string; body: ReactNode }[] = [
  {
    id: "short-version",
    title: "The short version",
    body: (
      <>
        <Bullets
          items={[
            "SONORA keeps what you give it (your account, profile, rooms, messages, playlists) and a record of what you listen to in rooms, so the features that use them can work.",
            "SONORA does not sell your data, does not show advertising, and has no analytics or tracking cookies.",
            "Music, calls and screen sharing are not recorded or stored by SONORA. Music plays through YouTube's or Spotify's own player; voice, video and screen sharing go directly between people's browsers.",
            "Messages are not end-to-end encrypted. They are stored in our database and protected by access rules, and the person who runs SONORA can technically read the database.",
            "You can download your data and delete your account yourself, in Settings, Account. Deleting is permanent.",
          ]}
        />
      </>
    ),
  },
  {
    id: "what-we-collect",
    title: "What SONORA collects",
    body: (
      <>
        <p>
          <strong className="text-ink">When you sign up:</strong> your email address, a username, a display name and a password. The
          password is handled by our sign-in provider (Supabase) and kept by it in scrambled (hashed) form. SONORA&apos;s own code
          never stores your password and never writes it to a log.
        </p>
        <p>
          <strong className="text-ink">Your profile:</strong> an optional picture and cover picture, a short bio, favourite genres,
          listening interests, and the privacy choices you make.
        </p>
        <p>
          <strong className="text-ink">What you make or do:</strong> rooms you create (name, description, tags, cover, settings), your
          messages (text, emoji, stickers, the GIF you chose, files you upload, reactions, pins), playlists, liked tracks, saved albums,
          followed artists, recently played tracks, songs you add to a room&apos;s queue, friend requests, follows, blocks, room
          invitations, notifications, and any reports you file.
        </p>
        <p>
          <strong className="text-ink">What you listen to:</strong> when you listen in a room, SONORA records for how long, which tracks,
          and who else was there. It uses this for your listening insights, achievements and the activity feed, and shows each part only
          as your privacy settings allow.
        </p>
        <p>
          <strong className="text-ink">Presence:</strong> when you were last active, and, while it is happening, whether you are in a
          voice call or sharing your screen in a room.
        </p>
        <p>
          <strong className="text-ink">Technical data:</strong> our hosting provider sees your IP address, browser type and the pages you
          ask for, and keeps ordinary server logs. Your browser can send SONORA an error report when something breaks (it contains no
          passwords and no message text). SONORA also keeps small counters that limit how fast one account can do things, to stop abuse.
        </p>
        <p>
          <strong className="text-ink">Voice, video and screen sharing:</strong> your camera is off unless you turn it on. The sound and the pictures go straight between the browsers of
          the people in the room. They do not pass through SONORA and are not recorded by it. To connect, browsers must tell each other
          their network addresses, so <em>other people in the call can see your IP address</em>, and so does the STUN server that helps
          browsers find each other (Google&apos;s public STUN servers, unless SONORA is set up to use others).
        </p>
        <p>
          <strong className="text-ink">If you connect Spotify:</strong> Spotify&apos;s permission for SONORA is kept in a protected
          cookie in your browser, not in SONORA&apos;s database. Disconnecting removes it.
        </p>
      </>
    ),
  },
  {
    id: "why",
    title: "Why SONORA uses it, and what it does not do",
    body: (
      <>
        <p>SONORA uses your information to:</p>
        <Bullets
          items={[
            "run your account and the features you ask for (rooms, music, chat, voice, friends, library);",
            "keep SONORA safe: stop abuse, enforce the rules, and look into reports;",
            "show you notifications and the activity you chose to see;",
            "fix problems and keep SONORA running.",
          ]}
        />
        <p>
          SONORA <strong className="text-ink">does not</strong> sell your information, show advertising, build advertising profiles, or
          use analytics or tracking cookies. SONORA does not send marketing email. Email is used for sign-up confirmation, password
          reset and similar messages about your account.
        </p>
      </>
    ),
  },
  {
    id: "who-sees",
    title: "Who can see what",
    body: (
      <>
        <Bullets
          items={[
            <>
              <strong className="text-ink">Your profile and activity</strong> are shown to other people only as your privacy settings
              allow (Settings, Privacy). Your profile can be visible to everyone, to friends only, or to nobody; your favourite artists,
              listening history, achievements and activity each have their own choice. Your username and display name are visible to
              people who share a room or conversation with you.
            </>,
            <>
              <strong className="text-ink">Rooms:</strong> a public room&apos;s name, description, tags and member count can be seen by
              other signed-in people. What is said in a room is seen by the people in that room.
            </>,
            <>
              <strong className="text-ink">Direct messages</strong> are seen by the two people in the conversation.
            </>,
            <>
              <strong className="text-ink">Pictures:</strong> profile pictures, cover pictures and room covers are stored in public
              folders: anyone who has the exact file address can open the picture, even without an account. File names are long random
              codes that cannot be guessed. Files you share in chat are private to the room or conversation.
            </>,
            <>
              <strong className="text-ink">The person who runs SONORA</strong> can technically read everything in the database, including
              private messages, because messages are not end-to-end encrypted. They look at private content only to look into a report,
              keep SONORA secure, or comply with the law.
            </>,
            <>
              <strong className="text-ink">Reports:</strong> if you report a person or a message, the person who runs SONORA reads it.
              The person you reported is not told who reported them. For a message, SONORA keeps a copy of what it said, because
              messages can be deleted after being reported.
            </>,
          ]}
        />
      </>
    ),
  },
  {
    id: "other-companies",
    title: "Other companies involved",
    body: (
      <>
        <p>SONORA could not run without these services. Each has its own privacy policy.</p>
        <Bullets
          items={[
            <>
              <strong className="text-ink">Supabase</strong> keeps accounts, the database, uploaded files and live updates, and sends
              the sign-up and password emails. (<DocLink href="https://supabase.com/privacy">Privacy policy</DocLink>)
            </>,
            <>
              <strong className="text-ink">Vercel</strong> hosts the website and runs its code, and sees ordinary request information
              such as IP addresses. (<DocLink href="https://vercel.com/legal/privacy-policy">Privacy policy</DocLink>)
            </>,
            <>
              <strong className="text-ink">YouTube (Google):</strong> SONORA uses YouTube API Services. YouTube rooms play videos in
              YouTube&apos;s own player, which may set cookies and collect information as YouTube describes. Searching for music sends
              your search words from SONORA&apos;s server to YouTube. By using SONORA&apos;s YouTube features you agree to be bound by the{" "}
              <DocLink href="https://www.youtube.com/t/terms">YouTube Terms of Service</DocLink>, and Google&apos;s use of information is
              described in the <DocLink href="https://policies.google.com/privacy">Google Privacy Policy</DocLink>.
            </>,
            <>
              <strong className="text-ink">Spotify:</strong> if you connect Spotify, you sign in to Spotify directly and Spotify&apos;s
              player plays the music on your own Premium account.{" "}
              (<DocLink href="https://www.spotify.com/legal/privacy-policy/">Privacy policy</DocLink>)
            </>,
            <>
              <strong className="text-ink">GIPHY:</strong> when you search for a GIF, your search words go from SONORA&apos;s server to
              GIPHY, and GIFs shown in chat are loaded from GIPHY by your browser.{" "}
              (<DocLink href="https://support.giphy.com/hc/en-us/articles/360032872931-GIPHY-Privacy-Policy">Privacy policy</DocLink>)
            </>,
            <>
              <strong className="text-ink">Google STUN servers</strong> help voice and screen sharing connect (see above).
            </>,
          ]}
        />
        <p>
          SONORA is not affiliated with, endorsed by, or sponsored by Spotify, YouTube or Google. Their names belong to them.
        </p>
      </>
    ),
  },
  {
    id: "where",
    title: "Where your data is",
    body: (
      <p>
        The database and uploaded files are stored with Supabase in South Korea (Seoul). The website&apos;s code runs on
        Vercel&apos;s servers, currently in the United States. So your information is handled in both places, and the voice, music and
        GIF services above handle theirs wherever they operate. Laws on personal data differ between countries; where the law requires
        a safeguard for sending data abroad, <Fill value={legalFacts.operatorName} label="operator name" /> relies on the providers&apos;
        own safeguards [to be confirmed by the reviewer].
      </p>
    ),
  },
  {
    id: "keeping",
    title: "How long SONORA keeps it",
    body: (
      <>
        <Bullets
          items={[
            "Your account information, profile, library, rooms, messages, listening record and other content are kept until you delete them or delete your account. Nothing expires by itself.",
            "A message you delete leaves a marker (so replies still make sense) without its text, files, reactions or mentions.",
            <>
              Reports are kept while they are open and for up to <Fill value={legalFacts.reportRetentionMonths} label="months" /> months
              after they are resolved, then deleted.
            </>,
            "Server logs are kept by our hosting provider for the time its own plan allows [to be confirmed].",
            "SONORA does not keep backups today. If backups are added, data you delete may stay in a backup for a limited time [to be stated here before backups start].",
          ]}
        />
      </>
    ),
  },
  {
    id: "your-choices",
    title: "Your choices and rights",
    body: (
      <>
        <p>You can do these yourself, any time:</p>
        <Bullets
          items={[
            <>
              <strong className="text-ink">Download your data</strong> (Settings, Account): one file with your account, profile,
              library, rooms, messages, listening record, notifications and reports you made. Other people appear only by username, and
              what they wrote is not included.
            </>,
            <>
              <strong className="text-ink">Change or remove</strong> your profile details, picture and cover; delete your own messages;
              leave rooms; remove friends; block people; change who sees what.
            </>,
            <>
              <strong className="text-ink">Delete your account</strong> (Settings, Account). This is permanent and removes your profile,
              library, playlists, friends, follows, blocks, listening record, feed items, notifications, the messages you wrote, your
              uploaded pictures and chat files, and <strong className="text-ink">every room you host</strong> with everything in it. Your
              <strong className="text-ink"> direct conversations are deleted for both people</strong>, including what the other person
              wrote. Reports you filed stay without your name. You will be asked for your password and your username first.
            </>,
          ]}
        />
        <p>
          Depending on where you live (for example under the EU or UK GDPR, or California law), you may also have the right to ask
          what we hold, to have it corrected, deleted or moved, to object to some uses, and to complain to your data protection
          authority. To ask, write to <SupportEmail />. We aim to answer within 30 days [commitment to confirm].
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "How SONORA protects it",
    body: (
      <p>
        Connections to SONORA are encrypted (HTTPS). Every table in the database is protected by access rules that decide who may read
        or change each row, and these rules are tested automatically. Sign-in cookies cannot be read by page scripts. SONORA never keeps
        your password. No system is perfectly secure; if something happens that puts your information at risk, SONORA will tell the
        people affected and the authorities as the law requires.
      </p>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        SONORA is not for anyone under <Fill value={legalFacts.minimumAge} label="minimum age" />. If you think a younger person has an
        account, write to <SupportEmail /> and it will be removed.
      </p>
    ),
  },
  {
    id: "changes-contact",
    title: "Changes and contact",
    body: (
      <>
        <p>
          If this policy changes in a way that matters, SONORA will say so in the app before the change applies. The date at the top
          shows the last change. See also <DocLink href="/cookies">Cookies and local storage</DocLink> for exactly what SONORA keeps in
          your browser.
        </p>
        <p>
          SONORA is run by <Fill value={legalFacts.operatorName} label="operator name" /> (
          <Fill value={legalFacts.governingCountry} label="country" />). Questions, requests and complaints:{" "}
          <SupportEmail />.
        </p>
      </>
    ),
  },
];
