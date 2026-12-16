import Link from "next/link";
import type { ReactNode } from "react";

import { launchFlags, type LaunchFlags } from "@/config/launch";

export interface FaqItem {
  readonly id: string;
  readonly question: string;
  readonly answer: ReactNode;
}

const link = "font-semibold text-accent-text underline underline-offset-2";

/**
 * The questions on the landing page, answered only with what is true today. Where an answer depends on something that has to be
 * checked on the live site first (deleting an account, downloading your data, reporting a person or a message), the owner's switch
 * in src/config/launch.ts decides which version is shown, so the page never claims a thing before it has been seen to work.
 */
export function buildFaq(flags: LaunchFlags = launchFlags): FaqItem[] {
  return [
    {
      id: "what",
      question: "What is SONORA?",
      answer: (
        <p>
          A place to listen to music with friends. You open a room, add songs from YouTube or Spotify to a shared queue, and can talk by voice, share your screen and message each other while you listen. SONORA is in{" "}
          <strong className="text-ink">early access</strong>, so expect rough edges: <Link href="/status" className={link}>Build status</Link> says exactly what works today and what does not.
        </p>
      ),
    },
    {
      id: "music",
      question: "Does SONORA play the music itself?",
      answer: (
        <p>
          No. SONORA does not host, store or sell music, and it has no music library of its own. Songs play through YouTube&apos;s player or Spotify&apos;s player on your own device. More in <Link href="/copyright" className={link}>Copyright and music</Link>.
        </p>
      ),
    },
    {
      id: "premium",
      question: "Do I need Spotify Premium?",
      answer: (
        <p>
          Only for Spotify rooms, where each person plays the songs on their own Premium account. YouTube rooms need nothing. Spotify also limits how many people may use SONORA&apos;s Spotify features until it has approved the app, so Spotify rooms may not be open to everyone yet.
        </p>
      ),
    },
    {
      id: "together",
      question: "Will everyone hear the same thing at the same moment?",
      answer: (
        <p>
          In a YouTube room, each person can switch on &ldquo;Follow the host&rdquo;: SONORA then starts and steers that person&apos;s own YouTube player to match the room. How closely that holds on real connections is still being measured. In a Spotify room everyone shares the queue, but each person plays it on their own account, so it is not kept in step.
        </p>
      ),
    },
    {
      id: "devices",
      question: "Which browsers and devices work?",
      answer: (
        <p>
          Current Chrome, Edge, Firefox and Safari on a computer. The pages are made to fit a phone, but SONORA has not yet been tried on real phones: chat and watching a shared screen should work there, and starting a screen share needs a computer. Spotify&apos;s player does not run in phone browsers. On some strict networks (certain offices, schools and mobile carriers) voice and screen sharing may not connect.
        </p>
      ),
    },
    {
      id: "size",
      question: "How many people can be in a room?",
      answer: (
        <p>
          A room holds up to 50 people (the host can set it lower). Up to 8 can be in the voice chat at once, and a screen share can be watched by up to 6 people at a time.
        </p>
      ),
    },
    {
      id: "privacy",
      question: "Who can see my profile and what I say?",
      answer: (
        <p>
          New profiles are visible to friends only, and you choose who sees what in Settings. What you say in a room is seen by the people in that room; direct messages by the two of you. Messages are not end-to-end encrypted, and the person who runs SONORA can technically read them. SONORA shows no ads and uses no tracking. Details in the <Link href="/privacy" className={link}>Privacy Policy</Link>.
        </p>
      ),
    },
    {
      id: "safety",
      question: "Can I block or report someone?",
      answer: flags.accountTrustVerified ? (
        <p>
          Yes. Block anyone from their profile (they are not told). Report a room, a person or a single message; a person reads every report and the person reported is never told who reported them. The rules are in the <Link href="/community-guidelines" className={link}>Community Guidelines</Link>.
        </p>
      ) : (
        <p>
          You can block anyone from their profile (they are not told) and report a room. Reporting a person or a single message is built and is being checked before SONORA opens to everyone. A person reads every report. The rules are in the <Link href="/community-guidelines" className={link}>Community Guidelines</Link>.
        </p>
      ),
    },
    {
      id: "delete",
      question: "Can I delete my account and download my data?",
      answer: flags.accountTrustVerified ? (
        <p>
          Yes, both in Settings, Account. Downloading gives you one file of everything SONORA holds about you. Deleting is permanent: it removes your profile, library, messages and files, every room you host, and your direct conversations for both people. The <Link href="/privacy" className={link}>Privacy Policy</Link> lists exactly what is removed.
        </p>
      ) : (
        <p>
          Both are built into Settings and described in the <Link href="/privacy" className={link}>Privacy Policy</Link>, and they are being checked before SONORA opens to everyone. Deleting will be permanent: it removes your profile, library, messages and files, every room you host, and your direct conversations for both people.
        </p>
      ),
    },
    {
      id: "price",
      question: "Does it cost anything?",
      answer: (
        <p>
          There is no price and there are no ads today. SONORA is in early access; if that ever changes you will be told in the app before it applies.
        </p>
      ),
    },
    {
      id: "help",
      question: "Something is broken, or I have a question",
      answer: (
        <p>
          Check <Link href="/status" className={link}>Build status</Link> first, then write to us from the <Link href="/contact" className={link}>contact page</Link>.
        </p>
      ),
    },
  ];
}
