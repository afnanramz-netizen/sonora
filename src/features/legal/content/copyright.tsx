import type { ReactNode } from "react";

import { legalFacts } from "@/config/legal";

import { Bullets, DocLink, Fill, SupportEmail } from "../components/legal-document";

export const copyrightIntro =
  "SONORA does not host music. This page says where the music in SONORA comes from, what SONORA does and does not own, and what to do if you think something infringes your rights.";

export const copyrightSections: readonly { id: string; title: string; body: ReactNode }[] = [
  {
    id: "no-licence",
    title: "SONORA does not own or sell music",
    body: (
      <p>
        SONORA does not own, host, store, download, stream, record or rebroadcast any music, and it does not hold a music licence. There
        is no SONORA music library: the source called &ldquo;SONORA Music&rdquo; is shown as &ldquo;coming soon&rdquo; and does not
        exist today. If SONORA ever adds its own licensed music, this page will say so first.
      </p>
    ),
  },
  {
    id: "where-music-comes-from",
    title: "Where the music comes from",
    body: (
      <>
        <Bullets
          items={[
            <>
              <strong className="text-ink">YouTube rooms</strong> play videos in YouTube&apos;s own embedded player, on each
              listener&apos;s device. SONORA uses YouTube API Services to search for videos. The{" "}
              <DocLink href="https://www.youtube.com/t/terms">YouTube Terms of Service</DocLink> and{" "}
              <DocLink href="https://policies.google.com/privacy">Google Privacy Policy</DocLink> apply. A room starts the same video
              for everyone who agrees to follow it; each listener&apos;s own player plays it.
            </>,
            <>
              <strong className="text-ink">Spotify rooms</strong> use Spotify&apos;s own player, signed in to each listener&apos;s own
              Spotify Premium account. Everyone hears music from their own account and the playback is not synchronised. Spotify&apos;s
              terms apply, including that SONORA is for personal, non-commercial listening.
            </>,
            <>
              <strong className="text-ink">GIFs</strong> in chat come from GIPHY and are shown with GIPHY&apos;s attribution.
            </>,
          ]}
        />
        <p>
          A song can be missing, blocked in your country, or removed at any time by its owner or the service. SONORA cannot change that.
          SONORA is not affiliated with, endorsed by or sponsored by Spotify, YouTube or Google.
        </p>
      </>
    ),
  },
  {
    id: "your-files",
    title: "Files and pictures you add",
    body: (
      <p>
        You can add profile and cover pictures, room covers, and files in chat. Only add what you have the right to share. Pictures and
        covers are visible to anyone with the file address (see the <DocLink href="/privacy">Privacy Policy</DocLink>). Do not upload
        music or video you do not have the right to share.
      </p>
    ),
  },
  {
    id: "report-infringement",
    title: "Reporting a copyright problem",
    body: (
      <>
        <p>
          If you are a rights holder (or act for one) and believe something in SONORA infringes your rights, write to{" "}
          <SupportEmail /> with:
        </p>
        <Bullets
          items={[
            "who you are and how to reach you;",
            "what the work is, and that you own it or act for the owner;",
            "where in SONORA it is (a room name, a profile name, a message, or a link);",
            "a statement that you believe in good faith that the use is not authorised;",
            "a statement that the information is accurate.",
          ]}
        />
        <p>
          SONORA will look at it promptly, remove or disable access to what is shown to infringe, and may tell the person who shared it.
          Repeat infringers lose their accounts. Notices go to <Fill value={legalFacts.operatorName} label="operator name" /> [the
          formal notice process depends on your country and is to be reviewed].
        </p>
        <p>
          Anything that is only a song on YouTube or Spotify should be reported to YouTube or Spotify, because SONORA does not host it.
        </p>
      </>
    ),
  },
  {
    id: "limits",
    title: "Limits that come with the services",
    body: (
      <p>
        YouTube and Spotify give SONORA limited access. YouTube&apos;s allowance for searches is small and shared by everyone, and Spotify
        limits how many people can use a connected app until it has Spotify&apos;s approval. When a limit is reached, SONORA says so
        instead of failing quietly, and the affected feature resumes later or stays limited to the people Spotify has allowed.
      </p>
    ),
  },
];
