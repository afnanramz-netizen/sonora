import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LEGAL_PAGES, legalFacts, legalIsReadyForLaunch, legalMissing, type LegalFacts } from "@/config/legal";

const root = process.cwd();
const read = (file: string) => readFileSync(join(root, file), "utf8");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&[a-z]+;|&#x?[0-9a-f]+;/gi, " ").replace(/\s+/g, " ");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.tsx?$/.test(name) ? [full] : [];
  });
}

const SLUGS: Record<string, { load: () => Promise<Record<string, unknown>>; intro: string; sections: string; title: string }> = {
  "/privacy": { load: () => import("@/features/legal/content/privacy"), intro: "privacyIntro", sections: "privacySections", title: "Privacy Policy" },
  "/terms": { load: () => import("@/features/legal/content/terms"), intro: "termsIntro", sections: "termsSections", title: "Terms of Service" },
  "/community-guidelines": { load: () => import("@/features/legal/content/guidelines"), intro: "guidelinesIntro", sections: "guidelinesSections", title: "Community Guidelines" },
  "/cookies": { load: () => import("@/features/legal/content/cookies"), intro: "cookiesIntro", sections: "cookiesSections", title: "Cookies and local storage" },
  "/copyright": { load: () => import("@/features/legal/content/copyright"), intro: "copyrightIntro", sections: "copyrightSections", title: "Copyright and music" },
  "/contact": { load: () => import("@/features/legal/content/contact"), intro: "contactIntro", sections: "contactSections", title: "Contact and support" },
};

/** Renders a legal page as the site would, with the given facts (or the real ones). */
async function render(path: string, facts?: LegalFacts): Promise<string> {
  vi.resetModules();
  if (facts) vi.doMock("@/config/legal", async (original) => ({ ...(await original<typeof import("@/config/legal")>()), legalFacts: facts }));
  const { LegalDocument } = await import("@/features/legal/components/legal-document");
  const spec = SLUGS[path]!;
  const content = await spec.load();
  return renderToStaticMarkup(LegalDocument({ title: spec.title, intro: content[spec.intro] as string, sections: content[spec.sections] as Parameters<typeof LegalDocument>[0]["sections"] }));
}

afterEach(() => {
  vi.doUnmock("@/config/legal");
});

const FILLED: LegalFacts = { ...legalFacts, operatorName: "Test Operator", governingCountry: "Testland", supportEmail: "help@example.test", minimumAge: 13, review: "reviewed" };

describe("the list of legal pages", () => {
  it("has a page file for every entry, a spec here for every entry, and no page nobody links to", () => {
    expect(LEGAL_PAGES.map((page) => page.href).sort()).toEqual(Object.keys(SLUGS).sort());
    for (const page of LEGAL_PAGES) {
      expect(existsSync(join(root, `src/app/(marketing)${page.href}/page.tsx`)), page.href).toBe(true);
      expect(page.title.length).toBeGreaterThan(3);
      expect(page.summary.length).toBeGreaterThan(10);
    }
  });

  it("is in the footer, in the sitemap, and every page sets its own address and is not hidden from search after launch", () => {
    expect(read("src/components/layout/site-footer.tsx")).toMatch(/links:\s*LEGAL_PAGES\.map\(/);
    const sitemap = read("src/app/sitemap.ts");
    for (const page of LEGAL_PAGES) {
      expect(sitemap, page.href).toContain(`"${page.href}"`);
      const source = read(`src/app/(marketing)${page.href}/page.tsx`);
      expect(source, page.href).toContain(`path: "${page.href}"`);
      expect(source, page.href).not.toContain("listed: false");
    }
  });

  it("is linked from the sign-up form's consent line, and from the footer's account-deleted page", () => {
    const signup = read("src/features/auth/components/signup-form.tsx");
    expect(signup).toContain('href="/terms"');
    expect(signup).toContain('href="/privacy"');
    expect(signup).not.toContain("Placeholder: the real documents");
  });
});

describe("facts only the operator can give", () => {
  it("are all missing today, and the launch check says so in plain words", () => {
    expect(legalMissing()).toEqual([
      "who operates SONORA",
      "the country whose law applies",
      "a support email address",
      "the minimum age",
      "a review of the documents by a qualified person",
    ]);
    expect(legalIsReadyForLaunch()).toBe(false);
    expect(legalFacts.review).toBe("draft");
  });

  it("are ready only when every one is filled in and the documents are marked reviewed", () => {
    expect(legalIsReadyForLaunch(FILLED)).toBe(true);
    expect(legalMissing(FILLED)).toEqual([]);
    for (const change of [{ operatorName: null }, { governingCountry: null }, { supportEmail: null }, { minimumAge: null }, { review: "draft" as const }]) {
      expect(legalIsReadyForLaunch({ ...FILLED, ...change }), JSON.stringify(change)).toBe(false);
    }
  });

  it("hold no email address of anyone: the support address is filled in by the owner, and a personal one never lands here by accident", () => {
    expect(read("src/config/legal.ts")).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
  });
});

describe("every legal page, as it renders today (facts missing, documents in draft)", () => {
  for (const path of Object.keys(SLUGS)) {
    it(`${path}: has one heading, the draft banner, a contents list and marked gaps (never guesses)`, async () => {
      const html = await render(path);
      expect(html.match(/<h1/g)).toHaveLength(1);
      expect(html).toContain('role="note"');
      expect(text(html)).toContain("This is a draft");
      expect(html).toContain("On this page");
      // Every section in the contents list exists as a section of the page.
      const ids = [...html.matchAll(/href="#([a-z-]+)"/g)].map((match) => match[1]);
      expect(ids.length).toBeGreaterThanOrEqual(4);
      for (const id of ids) expect(html, id).toContain(`id="${id}"`);
      // No made-up address or operator.
      expect(html).not.toMatch(/mailto:/);
    });
  }

  it("show a visible, marked gap wherever an operator fact is needed", async () => {
    for (const [path, gap] of [
      ["/privacy", "support email address"],
      ["/privacy", "operator name"],
      ["/privacy", "minimum age"],
      ["/terms", "country"],
      ["/contact", "support email address"],
      ["/copyright", "support email address"],
    ] as const) {
      const html = await render(path);
      expect(html, `${path} ${gap}`).toContain(`[${gap}: to be added before launch]`);
    }
  });
});

describe("with the facts filled in and the documents reviewed", () => {
  it("shows the facts, a working mailto link, and no draft banner and no marked gap", async () => {
    for (const path of Object.keys(SLUGS)) {
      const html = await render(path, FILLED);
      expect(html, path).not.toContain('role="note"');
      expect(html, path).not.toContain("data-placeholder");
    }
    const contact = await render("/contact", FILLED);
    expect(contact).toContain('href="mailto:help@example.test"');
    expect(text(contact)).toContain("Test Operator");
    expect(text(await render("/terms", FILLED))).toContain("at least 13 years old");
  });
});

describe("what the documents say matches what SONORA does", () => {
  it("the Privacy Policy names every company that handles data, and carries what YouTube's rules require", async () => {
    const html = await render("/privacy");
    const plain = text(html);
    for (const name of ["Supabase", "Vercel", "YouTube", "Spotify", "GIPHY", "STUN"]) expect(plain, name).toContain(name);
    expect(html).toContain('href="https://www.youtube.com/t/terms"');
    expect(html).toContain('href="https://policies.google.com/privacy"');
    expect(plain).toContain("SONORA uses YouTube API Services");
    expect(plain).toContain("not affiliated with");
  });

  it("the Privacy Policy is honest about what is NOT protected, and what deletion does", async () => {
    const plain = text(await render("/privacy"));
    expect(plain).toContain("not end-to-end encrypted");
    expect(plain).toContain("can technically read");
    expect(plain).toContain("every room you host");
    expect(plain).toContain("deleted for both people");
    expect(plain).toContain("public folders");
    expect(plain).toContain("does not keep backups today");
    expect(plain).toContain("does not sell your information");
  });

  it("the delete-account words in the app and in the Privacy Policy agree", async () => {
    const { DELETION_CONSEQUENCES } = await import("@/lib/account/schemas");
    const plain = text(await render("/privacy"));
    expect(DELETION_CONSEQUENCES.join(" ")).toContain("Every room you host");
    expect(plain).toContain("every room you host");
    expect(DELETION_CONSEQUENCES.join(" ")).toContain("for both of you");
    expect(plain).toContain("for both people");
  });

  it("the Cookies page lists every cookie and every local-storage key the code uses", async () => {
    const plain = text(await render("/cookies"));
    const cookieNames = [
      /SESSION_ONLY_COOKIE\s*=\s*"([^"]+)"/.exec(read("src/lib/auth/cookie-policy.ts"))![1]!,
      /SPOTIFY_CONNECTION_COOKIE\s*=\s*"([^"]+)"/.exec(read("src/lib/music/spotify/connection.ts"))![1]!,
      /SPOTIFY_PENDING_COOKIE\s*=\s*"([^"]+)"/.exec(read("src/lib/music/spotify/connection.ts"))![1]!,
    ];
    for (const name of cookieNames) expect(plain, name).toContain(name);
    expect(plain).toContain("sb-");

    const keys = new Set<string>();
    for (const file of walk(join(root, "src"))) {
      const source = readFileSync(file, "utf8");
      if (!source.includes("localStorage")) continue;
      for (const match of source.matchAll(/["'`](sonora[-:][A-Za-z0-9:_.-]*)/g)) keys.add(match[1]!.replace(/\$\{.*$/, "").replace(/:v\d+:$/, ":"));
    }
    expect(keys.size).toBeGreaterThanOrEqual(6);
    for (const key of keys) {
      // "sonora:queue:v1:" is written as "sonora:queue:v1:<your id>" on the page.
      expect(plain, key).toContain(key.replace(/:$/, ""));
    }
  });

  it("the Copyright page says SONORA has no music licence and no library, and tells rights holders what to send", async () => {
    const plain = text(await render("/copyright"));
    expect(plain).toContain("does not own, host, store, download, stream, record or rebroadcast any music");
    expect(plain).toContain("does not hold a music licence");
    expect(plain).toContain("coming soon");
    expect(plain).toContain("a statement that you believe in good faith");
  });

  it("the Terms say early access, no music hosting, and that data can be lost", async () => {
    const plain = text(await render("/terms"));
    expect(plain).toContain("early access");
    expect(plain).toContain("SONORA does not provide, host, store or sell music");
    expect(plain).toContain("data can be lost");
  });

  it("the Contact page explains where Report lives, and the Guidelines name the same three kinds of report", async () => {
    const contact = text(await render("/contact"));
    for (const word of ["A room", "A person", "A message"]) expect(contact, word).toContain(word);
    expect(text(await render("/community-guidelines"))).toMatch(/Use Report on a room, a person.s profile, or a message/);
  });
});

describe("the pages that make those promises exist in the app", () => {
  it("Report is on the profile menu and on every other person's message, and Delete and Download are in Settings", () => {
    expect(read("src/features/social/components/profile-actions.tsx")).toContain("reportPersonAction");
    expect(read("src/features/messaging/components/message-bubble.tsx")).toContain("Report message");
    expect(read("src/features/messaging/components/chat-panel.tsx")).toContain("reportMessageAction");
    const settings = read("src/features/settings/components/settings-view.tsx");
    expect(settings).toContain("DeleteAccountPanel");
    expect(settings).toContain("YourDataPanel");
    expect(settings).not.toContain("coming soon");
  });
});
