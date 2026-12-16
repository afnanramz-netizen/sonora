import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { launchFlags } from "@/config/launch";
import { pendingEntries, readyEntries } from "@/config/foundation-status";
import { CommunitySection } from "@/features/landing/components/community-section";
import { EarlyAccess } from "@/features/landing/components/early-access";
import { FaqSection } from "@/features/landing/components/faq-section";
import { HeroCopy } from "@/features/landing/components/hero-copy";
import { HowItWorks, howItWorksTiles } from "@/features/landing/components/how-it-works";
import { ChatPreview, DiscoverPreview, ListeningPreview, ScreenSharePreview, VoicePreview } from "@/features/landing/components/showcase-mocks";
import { showcaseFeatures } from "@/features/landing/components/showcase";
import { TrustSection } from "@/features/landing/components/trust-section";
import { buildFaq } from "@/features/landing/faq";
import { ROOM_CAPACITY_MAX } from "@/lib/rooms/settings";
import { SCREEN_MAX_VIEWERS } from "@/lib/screen/constants";
import { VOICE_MAX_PARTICIPANTS } from "@/lib/voice/constants";

const root = process.cwd();
const read = (file: string) => readFileSync(join(root, file), "utf8");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&[a-z]+;|&#x?[0-9a-f]+;/gi, " ").replace(/\s+/g, " ");
const render = (node: Parameters<typeof renderToStaticMarkup>[0]) => text(renderToStaticMarkup(node));
/** A component drawn the way React draws it (its hooks need that), then reduced to its words. */
const draw = <P extends object>(component: ComponentType<P>, props?: P) => render(createElement(component as ComponentType<object>, props ?? {}));

/** Every piece of words on the landing page that is not an illustration. */
function landingText(): string {
  const faq = buildFaq().map((item) => `${item.question} ${render(item.answer)}`).join(" ");
  const features = showcaseFeatures.map((f) => `${f.eyebrow} ${f.title} ${f.body} ${f.points.join(" ")}`).join(" ");
  return [draw(HeroCopy, { actions: null }), draw(HowItWorks), features, draw(EarlyAccess), draw(CommunitySection), draw(TrustSection), draw(FaqSection), faq].join(" ");
}

describe("the landing page says nothing that is made up", () => {
  const all = landingText();
  // "What to expect today" repeats the Build status page, which says honestly that a few Home cards still show sample content. Those
  // entries (and only those) are taken out before the check for made-up content below; they are checked against the status page instead.
  const norm = (value: string) => value.replace(/[^a-z0-9]+/gi, " ").trim();
  const withoutStatus = [...readyEntries, ...pendingEntries].reduce((remaining, entry) => remaining.replace(norm(entry.description), " ").replace(norm(entry.title), " "), norm(all));

  it("has no sample rooms, sample people, demo badges or counts of invented rooms", () => {
    for (const phrase of ["Demo rooms", "Featured rooms", "Sample listeners", "sample room", "sample rooms", "Sample rooms", "sample content", "demo content", "Explore Music", "chill-vibes", "dreamscape"]) {
      expect(withoutStatus, phrase).not.toContain(norm(phrase));
    }
  });

  it("has no statistics, user counts, ratings or quotes: the only numbers are the three limits the code enforces (and the 1, 2, 3 of the steps)", () => {
    const numbers = new Set(all.match(/\b\d+(?:[.,]\d+)?\b/g) ?? []);
    expect([...numbers].sort()).toEqual(["1", "2", "3", String(VOICE_MAX_PARTICIPANTS), String(SCREEN_MAX_VIEWERS), String(ROOM_CAPACITY_MAX)].sort());
    for (const word of ["listeners worldwide", "rated", "stars", "testimonial", "trusted by", "million", "thousand", "%", "happy", "loved by"]) {
      expect(all.toLowerCase(), word).not.toContain(word.toLowerCase());
    }
  });

  it("states the three limits exactly as the code enforces them", () => {
    expect(all).toContain(`up to ${ROOM_CAPACITY_MAX} people`);
    expect(all).toContain(`Up to ${VOICE_MAX_PARTICIPANTS} can be in the voice chat`);
    expect(all).toContain(`up to ${SCREEN_MAX_VIEWERS} people at a time`);
    expect(all).toContain(`Up to ${SCREEN_MAX_VIEWERS} people can watch at once`);
    expect(all).toContain(`Up to ${VOICE_MAX_PARTICIPANTS} people in a voice chat`);
  });

  it("does not claim things that are not so: perfect sync, voice moderation by hosts, hosts deciding who may share, recording, 'crystal-clear'", () => {
    for (const phrase of ["same second", "Late joiners land", "Hosts decide who can share", "Host controls for busy rooms", "Crystal-clear", "deafen", "In sync", "Nothing is ever recorded", "Everyone hears the same moment", "in sync for everyone"]) {
      expect(all, phrase).not.toContain(phrase);
    }
  });

  it("says plainly that Spotify rooms are not in step, that SONORA is not end-to-end encrypted and does not host music", () => {
    expect(all).toContain("In a Spotify room everyone shares the queue, but each person plays it on their own account, so it is not kept in step");
    expect(all).toContain("not end-to-end encrypted");
    expect(all).toContain("does not host, store or sell music");
    expect(all).toContain("SONORA has not yet been tried on real phones");
  });
});

describe("what the page promises is checked against the build status", () => {
  it("'What to expect today' shows every entry of the Build status page, word for word, so the two cannot disagree", () => {
    const norm = (value: string) => value.replace(/[^a-z0-9]+/gi, " ").trim();
    const section = norm(draw(EarlyAccess));
    for (const entry of [...readyEntries, ...pendingEntries]) {
      expect(section, entry.id).toContain(norm(entry.title));
      expect(section, entry.id).toContain(norm(entry.description));
    }
  });

  it("the draft-legal note shows on the status list while the legal facts are missing", () => {
    expect(pendingEntries.some((entry) => entry.id === "legal")).toBe(true);
  });
});

describe("the owner's switch: nothing is claimed before it has been seen to work", () => {
  const answer = (flags: { accountTrustVerified: boolean }, id: string) => render(buildFaq(flags).find((item) => item.id === id)!.answer);

  it("is off today", () => {
    expect(launchFlags.accountTrustVerified).toBe(false);
  });

  it("with the switch off, account deletion, data download and reporting people and messages are described as 'being checked'", () => {
    expect(answer({ accountTrustVerified: false }, "delete")).toContain("being checked before SONORA opens to everyone");
    expect(answer({ accountTrustVerified: false }, "delete")).toContain("Deleting will be permanent");
    expect(answer({ accountTrustVerified: false }, "safety")).toContain("is built and is being checked before SONORA opens to everyone");
    expect(answer({ accountTrustVerified: false }, "safety")).not.toContain("Report a room, a person or a single message");
  });

  it("with the switch on, they are described as working", () => {
    expect(answer({ accountTrustVerified: true }, "delete")).toContain("Yes, both in Settings, Account");
    expect(answer({ accountTrustVerified: true }, "delete")).not.toContain("being checked");
    expect(answer({ accountTrustVerified: true }, "safety")).toContain("Report a room, a person or a single message");
  });

  it("the FAQ section shown on the page uses the real switch", () => {
    expect(read("src/features/landing/components/faq-section.tsx")).toContain("buildFaq()");
  });
});

describe("the illustrations say they are illustrations", () => {
  it("each carries the 'Illustration' badge and the made-up notice", () => {
    for (const preview of [ListeningPreview, VoicePreview, ScreenSharePreview, DiscoverPreview, ChatPreview]) {
      const html = draw(preview);
      expect(html).toContain("Illustration");
      expect(html).toContain("Made-up people and songs, for illustration.");
    }
  });

  it("the old 'In sync' and 'Preview' wording is gone from them", () => {
    const source = read("src/features/landing/components/showcase-mocks.tsx");
    expect(source).not.toContain("In sync");
    expect(source).not.toContain('label="Preview"');
  });
});

describe("the page is wired together properly", () => {
  const sectionIds = new Set(showcaseFeatures.map((feature) => feature.id));

  it("every feature tile jumps to a section that exists on the page", () => {
    for (const tile of howItWorksTiles) {
      expect(tile.href.startsWith("#"), tile.label).toBe(true);
      expect(sectionIds.has(tile.href.slice(1)), `${tile.label} -> ${tile.href}`).toBe(true);
    }
    expect(read("src/features/landing/components/showcase.tsx")).toContain("id={feature.id}");
  });

  it("only the illustrations use the sample data; nothing else on the landing page imports it", () => {
    const dir = join(root, "src/features/landing");
    const files = readdirSync(join(dir, "components")).filter((name) => name.endsWith(".tsx"));
    for (const name of files) {
      const source = read(`src/features/landing/components/${name}`);
      if (name === "showcase-mocks.tsx") continue;
      expect(source, name).not.toContain("mock-data");
    }
    expect(read("src/features/landing/faq.tsx")).not.toContain("mock-data");
  });

  it("the page has every section, in order, and the hero heading the hero region points at exists", () => {
    const page = read("src/app/(marketing)/page.tsx");
    const order = ["<HeroSection />", "<HowItWorks />", "<Showcase />", "<EarlyAccess />", "<CommunitySection />", "<TrustSection />", "<FaqSection />", "<FinalCta />"].map((tag) => page.indexOf(tag));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(read("src/features/landing/components/hero-copy.tsx")).toContain('id="hero-heading"');
    // Since the camera journey (Stage 7) the hero's region is drawn by JourneyRoot, which is told which heading names it.
    expect(read("src/features/landing/components/hero-section.tsx")).toContain('<JourneyRoot labelledBy="hero-heading"');
    expect(read("src/features/universe/journey/journey-root.tsx")).toContain("aria-labelledby={labelledBy}");
  });

  it("the buttons for visitors lead to sign-up and sign-in, and for members to the app", () => {
    const source = read("src/features/landing/components/landing-actions.tsx");
    expect(source).toContain('href="/signup"');
    expect(source).toContain('href="/login"');
    expect(source).toContain('href="/dashboard"');
    expect(source).toContain("getViewer()");
    expect(read("src/features/landing/components/hero-section.tsx")).toContain("<LandingActions />");
    expect(read("src/features/landing/components/final-cta.tsx")).toContain("<LandingActions");
  });
});
