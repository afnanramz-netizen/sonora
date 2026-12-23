import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { ADMIN_HOME, ADMIN_LOGIN, adminLoginUrl, decideAdminAccess, isAdminPath, safeAdminNext } from "@/features/admin/access";
import { AUDIT_ACTIONS, recordAdminAction, scrubDetails } from "@/features/admin/audit";
import { ADMIN_SECTIONS, groupsFor, sectionFor } from "@/features/admin/nav";
import { ADMIN_ROLES, PERMISSIONS, can, isAdminRole } from "@/features/admin/roles";

describe("who may see what", () => {
  it("knows the five roles and nothing else", () => {
    expect([...ADMIN_ROLES]).toEqual(["super_admin", "admin", "moderator", "content_manager", "support"]);
    for (const odd of ["owner", "Admin", "", null, undefined, 1]) expect(isAdminRole(odd)).toBe(false);
  });

  it("lets only a super admin manage roles, and everyone open the dashboard and their own account", () => {
    for (const role of ADMIN_ROLES) {
      expect(can(role, "roles.manage")).toBe(role === "super_admin");
      expect(can(role, "dashboard.view")).toBe(true);
      expect(can(role, "settings.account")).toBe(true);
    }
    expect(can("super_admin", "system.view")).toBe(true);
    expect(ADMIN_ROLES.filter((r) => can(r, "moderation.view"))).toEqual(["super_admin", "admin", "moderator"]);
    expect(Object.values(PERMISSIONS).every((roles) => roles.includes("super_admin" as never))).toBe(true);
  });

  it("shows each role only its own menu", () => {
    const hrefs = (role: (typeof ADMIN_ROLES)[number]) => groupsFor(role).flatMap((g) => g.sections.map((s) => s.href));
    expect(hrefs("super_admin")).toHaveLength(ADMIN_SECTIONS.length);
    expect(hrefs("support")).toEqual(["/admin/dashboard", "/admin/users", "/admin/rooms", "/admin/settings"]);
    expect(hrefs("content_manager")).toEqual(["/admin/dashboard", "/admin/music", "/admin/playlists", "/admin/settings"]);
    expect(sectionFor("/admin/users")).toMatchObject({ section: { label: "Users" } });
    // The menu's names and order are the ones the Stage 02 brief lists.
    expect(ADMIN_SECTIONS.map((s) => s.label)).toEqual(["Overview", "Users", "Listening Rooms", "Music Library", "Playlists", "Social Activity", "Moderation", "Analytics", "Integrations", "Notifications", "System Health", "Settings"]);
    expect(sectionFor("/admin/usersx")).toBeNull();
  });

  it("has a page file for every section", async () => {
    const { existsSync } = await import("node:fs");
    expect(ADMIN_SECTIONS).toHaveLength(12);
    for (const section of ADMIN_SECTIONS) expect(existsSync(`src/app/admin/(panel)/${section.href.split("/")[2]}/page.tsx`), section.href).toBe(true);
  });
});

describe("where a visitor belongs", () => {
  const decide = (visitor: Parameters<typeof decideAdminAccess>[0]) => decideAdminAccess(visitor, "users.view", "/admin/users");

  it("sends a stranger to the Control Room's own sign-in, remembering the page", () => {
    expect(decide({ kind: "signed_out" })).toEqual({ allow: false, to: "/admin/login?next=%2Fadmin%2Fusers" });
  });
  it("stops a normal member at the sign-in page, not somewhere else", () => {
    expect(decide({ kind: "not_admin" })).toEqual({ allow: false, to: "/admin/login?next=%2Fadmin%2Fusers" });
  });
  it("lets nobody in while the database is not set up", () => {
    expect(decide({ kind: "not_set_up" })).toEqual({ allow: false, to: ADMIN_LOGIN });
  });
  it("lets a role in only where it may go", () => {
    expect(decide({ kind: "admin", role: "support" })).toEqual({ allow: true });
    // Moderators need the member directory to do their work (without e-mail addresses); content managers do not.
    expect(decide({ kind: "admin", role: "moderator" })).toEqual({ allow: true });
    expect(decide({ kind: "admin", role: "content_manager" })).toEqual({ allow: false, to: ADMIN_HOME });
    expect(decideAdminAccess({ kind: "admin", role: "moderator" }, "users.export", "/admin/users")).toEqual({ allow: false, to: ADMIN_HOME });
  });

  it("only ever returns to a page inside the Control Room", () => {
    for (const bad of ["https://evil.example/admin", "//evil.example", "/dashboard", "/admin/login", "/admin", "/administrator", "/admin\\..\\x", 7, undefined]) {
      expect(safeAdminNext(bad), String(bad)).toBe(ADMIN_HOME);
    }
    expect(safeAdminNext("/admin/users?page=2")).toBe("/admin/users?page=2");
    expect(adminLoginUrl("/admin/dashboard")).toBe(ADMIN_LOGIN);
    expect(isAdminPath("/administrator")).toBe(false);
  });
});

describe("the audit log never takes secrets, and never breaks the action", () => {
  it("drops secret-looking fields at any depth", () => {
    expect(scrubDetails({ reason: "spam", password: "x", nested: { access_token: "y", ok: [{ Cookie: "z", n: 1 }] } })).toEqual({ reason: "spam", nested: { ok: [{ n: 1 }] } });
  });
  it("sends the scrubbed entry, and reports failure without throwing", async () => {
    const calls: unknown[] = [];
    const fine = { rpc: async (name: string, args: unknown) => (calls.push([name, args]), { error: null }) };
    expect(await recordAdminAction(fine, { action: "room.closed", targetType: "room", targetId: "1", details: { token: "t", why: "w" } })).toBe(true);
    expect(calls).toEqual([["admin_log_action", { p_action: "room.closed", p_target_type: "room", p_target_id: "1", p_details: { why: "w" } }]]);
    expect(await recordAdminAction({ rpc: async () => ({ error: { code: "42501" } }) }, { action: "admin.sign_in" })).toBe(false);
    expect(await recordAdminAction({ rpc: () => Promise.reject(new Error("offline")) }, { action: "admin.sign_out" })).toBe(false);
  });
  it("names the actions later stages must record", () => {
    for (const action of ["account.suspended", "account.restored", "room.closed", "content.removed", "admin.role_changed", "moderation.decided"]) expect(AUDIT_ACTIONS).toContain(action);
  });
});

/* ---- the gate in front of every page (src/proxy.ts) ----------------------- */

const session = { sub: null as string | null, role: null as string | null, rpcError: false, asked: 0 };
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getClaims: async () => ({ data: session.sub ? { claims: { sub: session.sub } } : null }) },
    rpc: async () => {
      session.asked += 1;
      return session.rpcError ? { data: null, error: { code: "PGRST202" } } : { data: session.role, error: null };
    },
  }),
}));
vi.mock("@/config/env.public", async (original) => ({
  ...(await original<typeof import("@/config/env.public")>()),
  isSupabaseConfigured: () => true,
  getSupabasePublicConfig: () => ({ url: "http://127.0.0.1:1", publishableKey: "k" }),
}));

describe("the proxy guards /admin before a page is drawn", () => {
  const visit = async (path: string) => {
    const { updateSession } = await import("@/lib/supabase/proxy");
    const response = await updateSession(new NextRequest(`http://localhost:3000${path}`));
    const to = response.headers.get("location");
    return to ? new URL(to).pathname + new URL(to).search : "through";
  };
  beforeEach(() => Object.assign(session, { sub: null, role: null, rpcError: false, asked: 0 }));

  it("turns a visitor to the admin sign-in, and leaves that page open", async () => {
    expect(await visit("/admin")).toBe("/admin/login");
    expect(await visit("/admin/users")).toBe("/admin/login?next=%2Fadmin%2Fusers");
    expect(await visit("/admin/login")).toBe("through");
  });
  it("turns a signed-in member without a role to the admin sign-in, and lets them see it", async () => {
    session.sub = "member";
    expect(await visit("/admin")).toBe("/admin/login");
    expect(await visit("/admin/dashboard")).toBe("/admin/login");
    expect(await visit("/admin/settings")).toBe("/admin/login?next=%2Fadmin%2Fsettings");
    expect(await visit("/admin/login")).toBe("through");
  });
  it("lets an administrator through, and asks the database each time", async () => {
    Object.assign(session, { sub: "boss", role: "super_admin" });
    expect(await visit("/admin/dashboard")).toBe("through");
    expect(await visit("/admin/system")).toBe("through");
    expect(session.asked).toBe(2);
  });
  const respond = async (path: string) => {
    const { updateSession } = await import("@/lib/supabase/proxy");
    return updateSession(new NextRequest(`http://localhost:3000${path}`));
  };
  const SPELLINGS = ["/%61dmin/dashboard", "/admin%2Fusers", "/%61dmin%2fusers", "/%2561dmin/dashboard", "/%252561dmin/dashboard", "//admin//users", "/admin/./users", "/x/../admin/users", "/admin\\users", "/%61%64%6d%69%6e/system"];

  it("treats every spelling of an admin address as that address (a percent-encoded spelling once walked past this gate on the live site)", async () => {
    for (const path of SPELLINGS) {
      expect(new URL((await respond(path)).headers.get("location") ?? "http://x/through").pathname, `visitor ${path}`).toBe("/admin/login");
      session.sub = "member";
      expect(new URL((await respond(path)).headers.get("location") ?? "http://x/through").pathname, `member ${path}`).toBe("/admin/login");
      session.sub = null;
    }
    // The sign-in page stays open in any spelling, and an administrator is let through (with nothing kept by a shared cache).
    expect((await respond("/%61dmin/login")).headers.get("location")).toBeNull();
    Object.assign(session, { sub: "boss", role: "super_admin" });
    for (const path of SPELLINGS) {
      const response = await respond(path);
      expect([path, response.headers.get("location")]).toEqual([path, null]);
      expect([path, response.headers.get("cache-control")]).toEqual([path, "private, no-store"]);
    }
  });

  it("does the same for the signed-in part of SONORA, and for the sign-in pages", async () => {
    for (const path of ["/%64ashboard", "/%6cibrary", "/%73ettings", "/rooms%2Fabc", "/u/%2e%2e/dashboard"]) {
      const to = (await respond(path)).headers.get("location");
      expect([path, to && new URL(to).pathname]).toEqual([path, "/login"]);
    }
    session.sub = "member";
    for (const path of ["/%6cogin", "/sign%75p"]) {
      const to = (await respond(path)).headers.get("location");
      expect([path, to && new URL(to).pathname]).toEqual([path, "/dashboard"]);
    }
  });

  it("keeps the Control Room's sign-in page out of shared caches, because it can name the signed-in person", async () => {
    session.sub = "member";
    expect((await respond("/admin/login")).headers.get("cache-control")).toBe("private, no-store");
  });

  it("lets nobody in when the database cannot answer", async () => {
    Object.assign(session, { sub: "boss", rpcError: true });
    expect(await visit("/admin/dashboard")).toBe("/admin/login");
    expect(decideAdminAccess({ kind: "not_set_up" }, "dashboard.view", "/admin/dashboard").allow).toBe(false);
  });
  it("leaves the rest of SONORA as it was, without asking about roles", async () => {
    expect(await visit("/")).toBe("through");
    expect(await visit("/dashboard")).toBe("/login?next=%2Fdashboard");
    session.sub = "member";
    expect(await visit("/dashboard")).toBe("through");
    expect(await visit("/login")).toBe("/dashboard");
    expect(session.asked).toBe(0);
  });
});
