import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The member side of suspensions: SONORA treats a suspended or deactivated account as NOT signed in, in one place
 * (getAuthUser), and sends them to a page that says why. What it must never do is lock everyone out because the database
 * hiccuped, or ask the database on every single request.
 */
vi.mock("server-only", () => ({}));

class Redirect extends Error {
  constructor(readonly to: string) {
    super(`redirect:${to}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock("@/config/env.public", () => ({ isSupabaseConfigured: () => true, getSupabasePublicConfig: () => ({ url: "http://127.0.0.1:1", publishableKey: "k" }) }));

interface Fake {
  signedIn: boolean;
  rpc: ReturnType<typeof vi.fn>;
}
let fake: Fake;

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => (fake.signedIn ? { data: { user: { id: "u-1", email: "a@example.com", email_confirmed_at: "2026-01-01", user_metadata: { full_name: "A" } } }, error: null } : { data: { user: null }, error: { message: "no" } }) },
    rpc: fake.rpc,
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: "u-1", username: "a_1", display_name: "A", avatar_path: null, bio: null, favorite_genres: [], listening_interests: [], created_at: "2026-01-01T00:00:00Z" } }) }) }),
    }),
  }),
}));

const answer = (state: string, until: string | null = null) => ({ data: [{ state, until }], error: null });

async function load() {
  vi.resetModules();
  return import("@/lib/auth/session");
}

beforeEach(() => {
  fake = { signedIn: true, rpc: vi.fn(async () => answer("active")) };
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("a restricted account is treated as signed out", () => {
  it("an ordinary account is signed in", async () => {
    const { getAuthUser, getRestriction } = await load();
    expect(await getAuthUser()).toMatchObject({ id: "u-1" });
    expect(await getRestriction()).toBeNull();
  });

  it("a suspended account is not signed in anywhere that asks, and says until when", async () => {
    fake.rpc = vi.fn(async () => answer("suspended", "2026-12-28T00:00:00Z"));
    const { getAuthUser, getRestriction } = await load();
    expect(await getAuthUser()).toBeNull();
    expect(await getRestriction()).toEqual({ state: "suspended", until: "2026-12-28T00:00:00Z" });
  });

  it("a deactivated account is not signed in, with no end date", async () => {
    fake.rpc = vi.fn(async () => answer("deactivated"));
    const { getAuthUser, getRestriction } = await load();
    expect(await getAuthUser()).toBeNull();
    expect(await getRestriction()).toEqual({ state: "deactivated", until: null });
  });

  it("asks only about the signed-in person, and only when someone is signed in", async () => {
    const { getRestriction } = await load();
    expect(await getRestriction()).toBeNull();
    expect(fake.rpc).toHaveBeenCalledWith("my_account_state");
    expect(fake.rpc.mock.calls.every((call) => call.length === 1)).toBe(true); // no user id is ever passed in
    fake = { signedIn: false, rpc: vi.fn(async () => answer("suspended", "2026-12-28T00:00:00Z")) };
    const again = await load();
    expect(await again.getRestriction()).toBeNull();
    expect(await again.getAuthUser()).toBeNull();
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("does not lock anyone out when the database cannot answer (or migration 26 has not been run yet)", async () => {
    fake.rpc = vi.fn(async () => ({ data: null, error: { code: "PGRST202", message: "not found" } }));
    const missing = await load();
    expect(await missing.getAuthUser()).toMatchObject({ id: "u-1" });
    fake.rpc = vi.fn(async () => {
      throw new Error("network");
    });
    const down = await load();
    expect(await down.getAuthUser()).toMatchObject({ id: "u-1" });
    fake.rpc = vi.fn(async () => ({ data: [{ state: "banished" }], error: null }));
    const odd = await load();
    expect(await odd.getAuthUser()).toMatchObject({ id: "u-1" });
  });

  it("remembers the answer for 15 seconds, so a busy page is not a stream of questions, then asks again", async () => {
    const { getRestriction } = await load();
    await getRestriction();
    await getRestriction();
    await getRestriction();
    expect(fake.rpc).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-12-21T12:00:16Z"));
    fake.rpc = vi.fn(async () => answer("suspended", "2026-12-28T00:00:00Z"));
    expect(await getRestriction()).toMatchObject({ state: "suspended" });
    expect(fake.rpc).toHaveBeenCalledTimes(1);
  });
});

describe("what a restricted person sees", () => {
  it("is sent to the page that explains, not to a sign-in page they would only bounce off", async () => {
    fake.rpc = vi.fn(async () => answer("suspended", "2026-12-28T00:00:00Z"));
    const { requireViewer } = await load();
    await expect(requireViewer()).rejects.toMatchObject({ to: "/account-restricted" });
  });

  it("a visitor who is not signed in still goes to sign in, remembering where they were going", async () => {
    fake.signedIn = false;
    const { requireViewer } = await load();
    await expect(requireViewer("/rooms")).rejects.toMatchObject({ to: expect.stringContaining("/login?next=") });
  });

  it("an ordinary person gets their profile", async () => {
    const { requireViewer } = await load();
    expect(await requireViewer()).toMatchObject({ id: "u-1" });
  });
});
