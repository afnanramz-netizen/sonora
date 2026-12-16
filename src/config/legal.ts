/**
 * The facts the legal pages need that only the person running SONORA can supply (Phase 12B).
 *
 * Until a value is filled in, the page shows a clearly marked placeholder instead of guessing, and
 * every legal page carries a "draft" banner. The documents are DRAFTS: written from what SONORA
 * actually does, to be read by a lawyer for your country before launch. Changing `review` to
 * "reviewed" is the owner's statement that this has happened; it removes the banner and nothing else.
 *
 * Nothing here is secret: it is all printed on the public pages. Do NOT put a personal email address
 * here unless you want it public; use an address made for SONORA.
 */
export interface LegalFacts {
  /** Who operates SONORA: a person's name or a project name. */
  readonly operatorName: string | null;
  /** The country whose law the terms are governed by and where complaints may go. */
  readonly governingCountry: string | null;
  /** A dedicated support address (reports, data requests, copyright notices). */
  readonly supportEmail: string | null;
  /** The youngest age allowed to use SONORA, in years. */
  readonly minimumAge: number | null;
  /** How long a resolved report is kept, in months. */
  readonly reportRetentionMonths: number;
  /** "draft" until a person qualified for your country has reviewed the documents. */
  readonly review: "draft" | "reviewed";
  /** The date these documents were last changed, as YYYY-MM-DD. */
  readonly lastChanged: string;
}

export const legalFacts: LegalFacts = {
  operatorName: null,
  governingCountry: null,
  supportEmail: null,
  minimumAge: null,
  reportRetentionMonths: 12,
  review: "draft",
  lastChanged: "2026-12-15",
};

export interface LegalPageInfo {
  readonly href: string;
  readonly title: string;
  readonly summary: string;
}

/** Every legal and trust page, in the order the footer and the contact page list them. */
export const LEGAL_PAGES: readonly LegalPageInfo[] = [
  { href: "/privacy", title: "Privacy Policy", summary: "What SONORA collects, why, who sees it, and how to download or delete it." },
  { href: "/terms", title: "Terms of Service", summary: "The rules for using SONORA." },
  { href: "/community-guidelines", title: "Community Guidelines", summary: "How to behave, and what happens when someone does not." },
  { href: "/cookies", title: "Cookies and local storage", summary: "Exactly what SONORA keeps in your browser." },
  { href: "/copyright", title: "Copyright and music", summary: "Where the music comes from, and how to report a copyright problem." },
  { href: "/contact", title: "Contact and support", summary: "How to reach a person, and how to report something." },
] as const;

/** True when every fact a launch needs is filled in and the documents have been reviewed. */
export function legalIsReadyForLaunch(facts: LegalFacts = legalFacts): boolean {
  return Boolean(facts.operatorName && facts.governingCountry && facts.supportEmail && facts.minimumAge && facts.review === "reviewed");
}

/** What is still missing, in plain words (used by the launch checklist and a test). */
export function legalMissing(facts: LegalFacts = legalFacts): string[] {
  const missing: string[] = [];
  if (!facts.operatorName) missing.push("who operates SONORA");
  if (!facts.governingCountry) missing.push("the country whose law applies");
  if (!facts.supportEmail) missing.push("a support email address");
  if (!facts.minimumAge) missing.push("the minimum age");
  if (facts.review !== "reviewed") missing.push("a review of the documents by a qualified person");
  return missing;
}
