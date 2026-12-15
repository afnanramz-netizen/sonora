import { ImageResponse } from "next/og";

import { siteConfig } from "@/config/site";

/**
 * The picture shown when a SONORA link is shared (chat apps, social sites): the brand mark, the name and the tagline on
 * Arctic Night. Drawn here with Next.js's own image tool, so there is no extra dependency and no stored file to go stale.
 * It claims nothing: no user counts, no quotes.
 */
export const alt = `${siteConfig.name}: ${siteConfig.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  const { background, surface, accent, ink } = siteConfig.colors;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 96px",
          background: `radial-gradient(circle at 78% 30%, ${surface} 0%, ${background} 62%)`,
          color: ink,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <svg width="120" height="120" viewBox="0 0 40 40">
            <defs>
              <linearGradient id="ring" x1="4" y1="3" x2="36" y2="37" gradientUnits="userSpaceOnUse">
                <stop offset="0" stopColor="#ffffff" />
                <stop offset="0.28" stopColor="#8fb3c7" />
                <stop offset="0.55" stopColor="#1e3a4b" />
                <stop offset="0.78" stopColor="#bfe4f3" />
                <stop offset="1" stopColor="#6f9db4" />
              </linearGradient>
              <linearGradient id="wave" x1="12" y1="8" x2="28" y2="32" gradientUnits="userSpaceOnUse">
                <stop offset="0" stopColor="#e9fbff" />
                <stop offset="0.5" stopColor="#7fd0ee" />
                <stop offset="1" stopColor="#3b8fb8" />
              </linearGradient>
            </defs>
            <circle cx="20" cy="20" r="17" fill="#0b1820" />
            <circle cx="20" cy="20" r="17" fill="none" stroke="url(#ring)" strokeWidth="2.6" />
            <path d="M27.2 13.2c-1.6-2.6-5.2-3.5-8-2.4-3 1.2-3.9 4.6-1.4 6.6 2.2 1.8 5.6 2 7.6 4.2 2 2.2.6 5.6-2.4 6.4-2.8.8-5.9-.3-7.4-2.8" fill="none" stroke="url(#wave)" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
          <div style={{ fontSize: 64, letterSpacing: "0.3em", fontWeight: 600 }}>{siteConfig.name}</div>
        </div>
        <div style={{ marginTop: 56, fontSize: 84, lineHeight: 1.05, fontWeight: 700, maxWidth: 900 }}>{siteConfig.tagline}</div>
        <div style={{ marginTop: 36, fontSize: 30, color: accent, maxWidth: 900 }}>Rooms, voice, screen sharing and messages, built around the music you share.</div>
      </div>
    ),
    size,
  );
}
