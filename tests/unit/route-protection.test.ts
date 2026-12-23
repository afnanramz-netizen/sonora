import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { PROTECTED_PREFIXES } from "@/lib/auth/routes";

/**
 * Authentication protection, checked from the source files themselves.
 *
 * These are not a replacement for trying the pages signed out (that was done
 * live, see docs/MUSIC_DISCOVERY.md section 13). They are a safety net: when
 * someone adds a new page, API route or Server Action later and forgets the
 * sign-in check, one of these fails and says which file.
 */

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function filesUnder(dir: string, name: RegExp): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir))) {
    const path = join(dir, entry);
    if (statSync(join(ROOT, path)).isDirectory()) found.push(...filesUnder(path, name));
    else if (name.test(entry)) found.push(path);
  }
  return found.sort();
}

describe("pages: the signed-in area is closed to visitors", () => {
  it("lists every top-level folder of the signed-in area in the protected paths", () => {
    const folders = readdirSync(join(ROOT, "src/app/(app)")).filter((entry) => statSync(join(ROOT, "src/app/(app)", entry)).isDirectory());
    expect(folders.length).toBeGreaterThan(5);
    for (const folder of folders) {
      expect(PROTECTED_PREFIXES, `/${folder} is in the signed-in area but not in PROTECTED_PREFIXES (src/lib/auth/routes.ts)`).toContain(`/${folder}`);
    }
  });

  it("keeps the second, server-side check in the signed-in layout", () => {
    const layout = read("src/app/(app)/layout.tsx");
    expect(layout).toContain("await requireViewer()");
  });
});

describe("API routes: every route checks who is asking", () => {
  /**
   * Public on purpose: nothing personal in the answer. Adding to this list needs a reason.
   * csp-report is called by browsers (never signed in, no cookies needed): it reads at most 8 KB,
   * keeps four harmless fields and always answers 204 (see its own tests).
   * client-error is called by SONORA's own pages when something breaks (a sign-in page can break too): same-site only,
   * 4 KB, every field checked and scrubbed again, one log line, always 204.
   * health/ready answers only "ready" or "degraded" (database and sign-in service reachable), reads nothing personal.
   */
  const PUBLIC_ROUTES = new Set([
    "src/app/api/health/route.ts",
    "src/app/api/health/ready/route.ts",
    "src/app/api/v1/playback/clock/route.ts",
    "src/app/api/v1/csp-report/route.ts",
    "src/app/api/v1/client-error/route.ts",
  ]);
  const GUARDED = /guardLibraryRequest|guardMusicRequest|guardSpotifyRequest|guardChatRequest|getAuthUser|getAdminVisitor|handleCatalog(List|Status|Resolve)|handleArtist|handleArtistAlbums|handleAlbum/;
  const routes = filesUnder("src/app/api", /^route\.ts$/);

  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(20);
  });

  for (const route of routes) {
    const label = relative("src/app/api", route);
    if (PUBLIC_ROUTES.has(route)) {
      it(`${label} is one of the public routes and carries no personal data`, () => {
        const text = read(route);
        expect(text).not.toMatch(/getAuthUser|createSupabase|cookies\(/);
        if (route.endsWith("csp-report/route.ts") || route.endsWith("client-error/route.ts")) expect(text).not.toMatch(/Response\.json|NextResponse\.json/); // never echoes anything back
      });
      continue;
    }
    it(`${label} is behind a sign-in check`, () => {
      expect(read(route)).toMatch(GUARDED);
    });
    it(`${label} refuses cross-site writes if it changes anything`, () => {
      const text = read(route);
      const writes = /export async function (POST|PUT|PATCH|DELETE)/.test(text);
      if (writes) expect(text).toMatch(/isSameOriginRequest|guardLibraryRequest|guardMusicRequest|guardSpotifyRequest|guardChatRequest/);
    });
  }

  it("keeps the chat routes' own guard strict: set up, same site for writes, signed in, in that order", () => {
    const text = read("src/lib/messaging/route-support.ts");
    const configured = text.indexOf("isSupabaseConfigured()");
    const sameSite = text.indexOf("isSameOriginRequest(");
    const signedIn = text.indexOf("await getAuthUser()");
    expect(configured).toBeGreaterThan(-1);
    expect(sameSite).toBeGreaterThan(configured);
    expect(signedIn).toBeGreaterThan(sameSite);
    // The secret key is never used by chat.
    expect(text).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role/);
  });

  it("never draws chat content as HTML (messages are text, always)", () => {
    for (const file of filesUnder("src/lib/messaging", /\.ts$/).concat(filesUnder("src/features/messaging", /\.tsx?$/), ["src/components/layout/notifications-menu.tsx"])) {
      expect(read(file), file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
    }
  });

  it("never lets any chat code touch the Supabase secret key", () => {
    for (const file of filesUnder("src/lib/messaging", /\.ts$/).concat(filesUnder("src/features/messaging", /\.tsx?$/), filesUnder("src/app/api/v1/chat", /\.ts$/))) {
      expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey/);
    }
  });

  it("keeps the shared catalog handlers behind the library guard, one guard per handler", () => {
    const text = read("src/lib/library/catalog-handlers.ts");
    const handlers = text.match(/export async function handle\w+/g) ?? [];
    const guards = text.match(/await guardLibraryRequest\(request\)/g) ?? [];
    expect(handlers.length).toBe(3);
    expect(guards.length).toBe(handlers.length);
  });

  it("asks the album and artist handlers to guard before touching Spotify", () => {
    const text = read("src/lib/music/catalog/handlers.ts");
    const guard = text.indexOf("guardLibraryRequest(request)");
    const spotify = text.indexOf("resolveSpotifyAccess(request");
    expect(guard).toBeGreaterThan(-1);
    expect(spotify).toBeGreaterThan(guard);
    // Every exported handler goes through that one function, never straight to Spotify.
    const exported = text.split("export function ").slice(1);
    expect(exported.length).toBe(3);
    for (const chunk of exported) expect(chunk.split("\n").slice(0, 8).join("\n")).toContain("readFromSpotify(");
  });
});

describe("Server Actions: every action checks who is acting", () => {
  /** Sign-in and account-recovery steps are for people who are not signed in. */
  const OPEN_ACTIONS = new Set(["signUpAction", "resendVerificationAction", "signInAction", "signOutAction", "requestPasswordResetAction", "adminSignInAction", "adminSignOutAction"]);
  const CHECKS = /requireMember\(|requireUser\(|getAuthUser\(|getAdminVisitor\(|requireAdmin\(/;
  // Any source file that starts with "use server", whatever it is called.
  const files = filesUnder("src", /\.tsx?$/).filter((file) => read(file).trimStart().startsWith('"use server"'));

  it("finds the action files (auth, library, catalog, rooms, room admin, invitations, friends, playlists, profiles, social, insights, achievements, feed, discovery, account, reports, admin, admin overview, user management)", () => {
    expect(files.length).toBe(19);
  });

  for (const file of files) {
    const chunks = read(file).split("export async function ").slice(1);
    for (const chunk of chunks) {
      const name = chunk.slice(0, chunk.indexOf("(")).trim();
      if (OPEN_ACTIONS.has(name)) continue;
      it(`${relative("src", file)}: ${name} checks the signed-in member first`, () => {
        // The check has to come near the top, before the work.
        expect(chunk.split("\n").slice(0, 12).join("\n")).toMatch(CHECKS);
      });
    }
  }
});

describe("social code (privacy, follows, blocks, profiles)", () => {
  const files = filesUnder("src/lib/social", /\.ts$/).concat(filesUnder("src/features/social", /\.tsx?$/), filesUnder("src/app/api/v1/profiles", /\.ts$/), filesUnder("src/app/(app)/u", /\.tsx?$/));

  it("finds the social files", () => {
    expect(files.length).toBeGreaterThan(15);
  });

  it("never touches the Supabase secret key", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey/);
  });

  it("never draws a person's words as HTML (names and bios are text, always)", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
  });

  it("reads and writes social data only through database functions, never straight from the tables", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/\.from\(["'](user_privacy|user_blocks|user_follows|friendships)["']\)/);
  });

  it("keeps the cover route's checks in order: set up, same site, signed in", () => {
    const text = read("src/app/api/v1/profiles/me/cover/route.ts");
    const configured = text.indexOf("isSupabaseConfigured()");
    const sameSite = text.indexOf("isSameOriginRequest(");
    const signedIn = text.indexOf("await getAuthUser()");
    expect(configured).toBeGreaterThan(-1);
    expect(sameSite).toBeGreaterThan(configured);
    expect(signedIn).toBeGreaterThan(sameSite);
  });

  it("protects the profile pages", () => {
    expect(PROTECTED_PREFIXES).toContain("/u");
    expect(PROTECTED_PREFIXES).toContain("/profile");
  });
});

describe("insights code (the listening record and its page)", () => {
  const files = filesUnder("src/lib/insights", /\.ts$/).concat(filesUnder("src/features/insights", /\.tsx?$/), filesUnder("src/app/api/v1/insights", /\.ts$/), filesUnder("src/app/(app)/insights", /\.tsx?$/));

  it("finds the insights files", () => {
    expect(files.length).toBeGreaterThan(12);
  });

  it("never touches the Supabase secret key", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey/);
  });

  it("never draws anything as HTML", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
  });

  it("never reads or writes the listening tables directly: only through database functions", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/\.from\(["'](listening_sessions|listening_days|listening_tracks|listening_companions|user_privacy)["']\)/);
  });

  it("never sends minutes, totals or progress to the database: the heartbeat carries only presence", () => {
    const text = read("src/features/insights/use-listening-beat.ts");
    const call = text.slice(text.indexOf('rpc("listening_heartbeat"'), text.indexOf("});", text.indexOf('rpc("listening_heartbeat"')));
    expect(call).toContain("p_room_id");
    expect(call).toContain("p_session_id");
    expect(call).toContain("p_playing");
    expect(call).toContain("p_visible");
    expect(call).toContain("p_track");
    expect(call).not.toMatch(/seconds|minutes|total|credit|progress|duration/i);
  });

  it("guards the genre route first, and protects the page", () => {
    const route = read("src/app/api/v1/insights/genres/route.ts");
    expect(route.indexOf("guardLibraryRequest(request)")).toBeGreaterThan(-1);
    expect(route.indexOf("guardLibraryRequest(request)")).toBeLessThan(route.indexOf("resolveSpotifyAccess("));
    expect(route.indexOf("guardLibraryRequest(request)")).toBeLessThan(route.indexOf("createSupabaseServerClient()"));
    expect(PROTECTED_PREFIXES).toContain("/insights");
  });
});

describe("achievements code (the engine's screens)", () => {
  const files = filesUnder("src/lib/achievements", /\.ts$/).concat(filesUnder("src/features/achievements", /\.tsx?$/), filesUnder("src/app/(app)/achievements", /\.tsx?$/));

  it("finds the achievements files", () => {
    expect(files.length).toBeGreaterThan(8);
  });

  it("never touches the Supabase secret key", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey/);
  });

  it("never draws anything as HTML", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
  });

  it("never reads or writes the achievement tables directly: only through database functions", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/\.from\(["'](achievement_definitions|user_achievements|voice_credit)["']\)/);
  });

  it("can only look and say 'seen': nothing in the app can unlock, grant or claim", () => {
    const calls = files.flatMap((file) => [...read(file).matchAll(/\.rpc\(\s*["']([a-z_]+)["']/g)].map((match) => match[1]));
    expect(new Set(calls)).toEqual(new Set(["get_my_achievements", "get_unseen_achievements", "mark_achievements_seen"]));
    for (const file of files) expect(read(file), file).not.toMatch(/evaluate_achievements|achievement_progress|grant_achievement|unlock_achievement/);
  });

  it("is protected, and the reveal is part of the signed-in area", () => {
    expect(PROTECTED_PREFIXES).toContain("/achievements");
    expect(read("src/app/(app)/layout.tsx")).toContain("<AchievementReveal />");
  });
});

describe("feed code (the social feed screens)", () => {
  const files = filesUnder("src/lib/feed", /\.ts$/).concat(filesUnder("src/features/feed", /\.tsx?$/), filesUnder("src/app/(app)/feed", /\.tsx?$/));

  it("finds the feed files", () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it("never touches the Supabase secret key", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey/);
  });

  it("never draws anything as HTML", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
  });

  it("never reads or writes the feed tables directly: only through database functions", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/\.from\(["'](activity_events|activity_reactions)["']\)/);
  });

  it("can only read the feed, react, and remove your own item: nothing in the app can write an event", () => {
    const calls = files.flatMap((file) => [...read(file).matchAll(/\.rpc\(\s*["']([a-z_]+)["']/g)].map((match) => match[1]));
    expect(new Set(calls)).toEqual(new Set(["get_feed", "get_listening_now", "toggle_activity_reaction", "hide_my_activity"]));
    for (const file of files) expect(read(file), file).not.toMatch(/activity_record|activity_can_see_person|activity_event_visible|activity_reactions_json|insert_activity|post_activity/);
  });

  it("is protected, in the menu, and left out of the five-slot phone tab bar", () => {
    expect(PROTECTED_PREFIXES).toContain("/feed");
    expect(read("src/config/nav.ts")).toContain('href: "/feed"');
    expect(read("src/components/layout/mobile-tab-bar.tsx")).toContain('item.href !== "/feed"');
  });

  it("listens on the person's own private channel only, never on a shared or global one", () => {
    const live = read("src/features/live-rooms/hooks/use-user-live.ts");
    expect(live).toContain("`${channel}:${userId}`");
    expect(live).toMatch(/channel: "user" \| "feed" = "user"/);
    expect(read("src/features/feed/components/feed-view.tsx")).toContain('useUserLive(viewerId, check, "feed")');
  });
});

describe("discovery code (rooms, tags, reports and people)", () => {
  const files = filesUnder("src/lib/people", /\.ts$/).concat(filesUnder("src/features/discovery", /\.tsx?$/), filesUnder("src/app/(app)/people", /\.tsx?$/));

  it("finds the discovery files", () => {
    expect(files.length).toBeGreaterThan(9);
  });

  it("never touches the Supabase secret key", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey/);
  });

  it("never draws anything as HTML", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/);
  });

  it("never reads or writes the reports table directly: only through database functions", () => {
    for (const file of files.concat(filesUnder("src/lib/rooms", /\.ts$/), filesUnder("src/features/live-rooms", /\.tsx?$/))) expect(read(file), file).not.toMatch(/\.from\(["']room_reports["']\)/);
  });

  it("can only search people, report a room and read your own room's reports", () => {
    const calls = files.flatMap((file) => [...read(file).matchAll(/\.rpc\(\s*["']([a-z_]+)["']/g)].map((match) => match[1]));
    expect(new Set(calls)).toEqual(new Set(["discover_people", "report_room", "list_room_reports"]));
  });

  it("asks the database for the room list, tags and one room's community through functions only", () => {
    const calls = filesUnder("src/lib/rooms", /\.ts$/).flatMap((file) => [...read(file).matchAll(/\.rpc\(\s*["']([a-z_]+)["']/g)].map((match) => match[1]));
    for (const name of ["discover_rooms", "list_room_tags", "get_room_community"]) expect(calls, name).toContain(name);
  });

  it("is protected, in the menu, and left out of the five-slot phone tab bar", () => {
    expect(PROTECTED_PREFIXES).toContain("/people");
    expect(read("src/config/nav.ts")).toContain('href: "/people"');
    expect(read("src/components/layout/mobile-tab-bar.tsx")).toContain('item.href !== "/people"');
  });
});

describe("notification code (the bell and its switches)", () => {
  const files = filesUnder("src", /\.tsx?$/);

  it("never reads or writes the notification tables directly: only through database functions", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/\.from\(["'](notifications|notification_preferences)["']\)/);
  });

  it("cannot make, forge or change a notification: nothing in the app calls the functions that write them", () => {
    for (const file of files) expect(read(file), file).not.toMatch(/notify_user|notification_allowed|recommend_room_if_due|notify_after_/);
  });

  it("only lists, marks read and reads or sets your own switches", () => {
    const calls = new Set(files.flatMap((file) => [...read(file).matchAll(/\.rpc\(\s*["']([a-z_]*notification[a-z_]*)["']/g)].map((match) => match[1])));
    expect([...calls].sort()).toEqual(["get_notification_preferences", "list_notifications", "mark_notifications_read", "set_notification_preferences"]);
  });
});

describe("the Supabase secret key (Phase 11A)", () => {
  it("is not read, named or defined anywhere in the app: everything runs as the signed-in person", () => {
    const files = filesUnder("src", /\.tsx?$/);
    expect(files.length).toBeGreaterThan(300);
    for (const file of files) expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey|sb_secret_/);
  });

  it("is not in the example settings either, and no setting could carry it by accident", () => {
    expect(read(".env.example")).not.toMatch(/SUPABASE_SECRET_KEY|SERVICE_ROLE|LIVEKIT|MUSIC_PROVIDER/);
  });
});

