import type { ReactNode } from "react";

import { DocLink } from "../components/legal-document";

export const cookiesIntro =
  "SONORA only keeps in your browser what it needs to work and to remember your choices. It uses no advertising cookies, no analytics and no tracking, so there is no cookie banner to click away.";

interface Row {
  readonly name: string;
  readonly what: string;
  readonly lasts: string;
}

const cookies: readonly Row[] = [
  { name: "sb-…-auth-token (one or more pieces)", what: "Keeps you signed in. Set by SONORA's sign-in provider (Supabase).", lasts: "While you stay signed in. If you did not tick “Remember me”, until you close the browser; otherwise up to 400 days." },
  { name: "sonora-session-only", what: "Remembers that you did not tick “Remember me”.", lasts: "Until you close the browser." },
  { name: "sonora-spotify", what: "Your Spotify connection, only if you connect Spotify.", lasts: "Up to 180 days (or until you close the browser if you did not tick “Remember me”), or until you disconnect." },
  { name: "sonora-spotify-auth", what: "A temporary note while you are in the middle of connecting Spotify.", lasts: "10 minutes." },
];

const storage: readonly Row[] = [
  { name: "sonora-theme", what: "Your dark or light theme.", lasts: "Until you clear it." },
  { name: "sonora-demo-settings", what: "The Settings choices that are saved on this device only (some notification and audio switches).", lasts: "Until you clear it or reset Settings." },
  { name: "sonora-recent-emoji", what: "The emoji you used most recently.", lasts: "Until you clear it." },
  { name: "sonora:recent-searches:v1", what: "Your recent music searches. They stay on this device and are never sent to SONORA.", lasts: "Until you clear them." },
  { name: "sonora:player:volume:v1", what: "Your volume setting.", lasts: "Until you clear it." },
  { name: "sonora:admin:sidebar", what: "Whether a side menu is folded away.", lasts: "Until you clear it." },
  { name: "sonora:autoplay", what: "Whether a YouTube room plays a suggested song when its queue ends.", lasts: "Until you clear it." },
  { name: "sonora:queue:v1:<your id>", what: "Your personal play queue.", lasts: "Until you clear it." },
  { name: "sonora-demo-room", what: "The choices you made in the sample room on the home page.", lasts: "Until you clear it." },
];

function Table({ caption, rows }: { caption: string; rows: readonly Row[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
        <caption className="pb-2 text-left text-xs font-bold tracking-[0.2em] text-ink-faint uppercase">{caption}</caption>
        <thead>
          <tr className="border-b border-border-strong text-ink">
            <th scope="col" className="py-2 pr-4 font-semibold">Name</th>
            <th scope="col" className="py-2 pr-4 font-semibold">What it is for</th>
            <th scope="col" className="py-2 font-semibold">How long</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} className="border-b border-border align-top">
              <th scope="row" className="py-3 pr-4 font-mono text-xs font-medium break-all text-ink">{row.name}</th>
              <td className="py-3 pr-4 text-ink-muted">{row.what}</td>
              <td className="py-3 text-ink-muted">{row.lasts}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const cookiesSections: readonly { id: string; title: string; body: ReactNode }[] = [
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <>
        <p>
          A cookie is a small note a website asks your browser to keep. SONORA&apos;s cookies are all needed to work, cannot be read by
          page scripts (they are marked HttpOnly), are not sent to other websites (SameSite), and are only sent over a secure connection.
        </p>
        <Table caption="Cookies" rows={cookies} />
      </>
    ),
  },
  {
    id: "local-storage",
    title: "Local storage",
    body: (
      <>
        <p>
          Local storage is a place in your browser where a website can keep small settings. These stay on your device. Clearing your
          browser&apos;s site data removes them, and SONORA will use its defaults again.
        </p>
        <Table caption="Local storage" rows={storage} />
      </>
    ),
  },
  {
    id: "other-companies",
    title: "Cookies from other companies",
    body: (
      <>
        <p>
          When a YouTube room plays, YouTube&apos;s own player loads from youtube.com and may set its own cookies or keep its own
          information, as described in the <DocLink href="https://policies.google.com/technologies/cookies">Google cookies policy</DocLink>.
          Spotify&apos;s player does the same when you use a Spotify room. GIFs in chat load from GIPHY. SONORA does not control these;
          they only happen when you use those features.
        </p>
      </>
    ),
  },
  {
    id: "your-choices",
    title: "Your choices",
    body: (
      <p>
        You can delete cookies and site data in your browser at any time; you will be signed out and your device-only settings will reset.
        Blocking all cookies will stop sign-in from working. Because SONORA keeps only what it needs, it does not ask for consent to
        optional cookies; if that ever changes, this page and a choice in the app will change first. See the{" "}
        <DocLink href="/privacy">Privacy Policy</DocLink> for everything else SONORA holds.
      </p>
    ),
  },
];
