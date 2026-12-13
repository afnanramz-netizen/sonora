/**
 * Tests the REAL migrations (profiles, rooms, friends, rooms-and-invitations) in
 * an embedded Postgres. Proves: room details and capacity rules; who may edit;
 * public discovery shows only open public rooms; private rooms stay private;
 * joining, leaving and capacity; roles can only change through the host; people
 * are removed only by those allowed; ownership transfer is safe; a closed room
 * takes nothing new; invitations (friends only, accept, decline, expire, revoke);
 * invitation links (hashed token, use limit, expiry, revoke); the activity list;
 * the live messages and who may receive or send presence; the cover bucket.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import { createHash, randomBytes } from "node:crypto";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, asAnon, errorCode, errorMessage, signUp } = harness(() => db);

let host: string;
let mod: string;
let member: string;
let friend: string;
let stranger: string;

beforeAll(async () => {
  db = await createDb([MIGRATIONS.profiles, MIGRATIONS.rooms, MIGRATIONS.friends, MIGRATIONS.invitations]);
});
beforeEach(async () => {
  host = await signUp("Host Person");
  mod = await signUp("Moderator Person");
  member = await signUp("Member Person");
  friend = await signUp("Friend Person");
  stranger = await signUp("Stranger Person");
});
afterAll(async () => {
  await db.close();
});

type Source = "sonora" | "spotify" | "youtube";
interface RoomOptions {
  source?: Source;
  isPrivate?: boolean;
  name?: string;
  description?: string | null;
  maxMembers?: number;
  invitePolicy?: "host_only" | "managers" | "members";
  linksEnabled?: boolean;
  modsCanRemove?: boolean;
}

async function createRoom(userId: string, options: RoomOptions = {}): Promise<string> {
  const source = options.source ?? "spotify";
  const result = await asUser(userId, () =>
    db.query<{ id: string }>(
      `insert into public.rooms
         (host_id, name, category, is_private, music_source, description, max_members, invite_policy, links_enabled, mods_can_remove)
       values ($1, $2, 'Music', $3, $4, $5, $6, $7, $8, $9) returning id`,
      [
        userId,
        options.name ?? `Room ${Math.random().toString(16).slice(2, 8)}`,
        options.isPrivate ?? source === "youtube",
        source,
        options.description ?? null,
        options.maxMembers ?? 50,
        options.invitePolicy ?? "managers",
        options.linksEnabled ?? true,
        options.modsCanRemove ?? true,
      ],
    ),
  );
  return result.rows[0]!.id;
}

/** Puts someone in a room directly (as the database owner), with a role. */
async function seat(roomId: string, userId: string, role: "member" | "co_host" = "member") {
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, $3)`, [roomId, userId, role]);
}

async function befriend(a: string, b: string) {
  await db.query(`insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [a, b]);
}

const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) =>
  asUser(userId, () => db.query<T>(sql, params));

async function one<T>(userId: string, sql: string, params: unknown[] = []): Promise<T> {
  const result = await q<Record<string, T>>(userId, sql, params);
  return Object.values(result.rows[0]!)[0]!;
}

const joinRoom = (userId: string, roomId: string) => one<string>(userId, `select public.join_room($1)`, [roomId]);
const roleOf = async (roomId: string, userId: string) =>
  (await db.query<{ role: string }>(`select role from public.room_members where room_id = $1 and user_id = $2`, [roomId, userId])).rows[0]?.role ?? null;
const roomRow = async (roomId: string) => (await db.query<Record<string, unknown>>(`select * from public.rooms where id = $1`, [roomId])).rows[0]!;
const events = async (roomId: string) =>
  (await db.query<{ kind: string; actor_id: string | null; subject_id: string | null; detail: string | null }>(`select kind, actor_id, subject_id, detail from public.room_events where room_id = $1 order by id`, [roomId])).rows;

const sha = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const inHours = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

async function makeLink(userId: string, roomId: string, { maxUses = 5, hours = 24 } = {}) {
  const token = newToken();
  const id = await one<string>(userId, `select public.create_invite_link($1, $2, $3, $4)`, [roomId, sha(token), maxUses, inHours(hours)]);
  return { id, token, hash: sha(token) };
}
const joinByLink = (userId: string, token: string) => one<string>(userId, `select public.join_room_by_link($1)`, [sha(token)]);

async function invite(userId: string, roomId: string, invitee: string) {
  return one<string>(userId, `select public.invite_to_room($1, $2)`, [roomId, invitee]);
}
const respond = (userId: string, id: string, accept: boolean) => one<string>(userId, `select public.respond_to_invitation($1, $2)`, [id, accept]);

/** A private room with a host, a moderator and a member already inside. */
async function privateRoom(options: RoomOptions = {}) {
  const roomId = await createRoom(host, { isPrivate: true, ...options });
  await seat(roomId, mod, "co_host");
  await seat(roomId, member, "member");
  return roomId;
}

describe("migration", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    await expect(db.exec(MIGRATIONS.invitations)).resolves.toBeDefined();
  });

  it("turns Row Level Security on for every new table and gives the anonymous role nothing", async () => {
    for (const table of ["room_events", "room_invitations", "room_invite_links"]) {
      const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = 'public.${table}'::regclass`);
      expect(rls.rows[0]?.relrowsecurity, table).toBe(true);
      const anon = await db.query<{ ok: boolean }>(`select has_table_privilege('anon', 'public.${table}', 'select') as ok`);
      expect(anon.rows[0]?.ok, table).toBe(false);
    }
  });

  it("never lets the browser read invite links directly (the token hash stays in the database)", async () => {
    const ok = await db.query<{ ok: boolean }>(`select has_table_privilege('authenticated', 'public.room_invite_links', 'select') as ok`);
    expect(ok.rows[0]?.ok).toBe(false);
    const roomId = await privateRoom();
    await makeLink(host, roomId);
    expect(await errorCode(() => q(host, `select * from public.room_invite_links`))).toBe("42501");
  });

  it("leaves existing rooms open, with the capacity the old code enforced", async () => {
    const roomId = await createRoom(host, { isPrivate: false });
    expect(await roomRow(roomId)).toMatchObject({ status: "open", max_members: 50, invite_policy: "managers", links_enabled: true, mods_can_remove: true, closed_at: null });
  });

  it("does not let a signed-out visitor call any new function", async () => {
    for (const fn of [
      "discover_rooms(text, text, text, integer, integer)",
      "invite_to_room(uuid, uuid)",
      "respond_to_invitation(uuid, boolean)",
      "create_invite_link(uuid, text, integer, timestamptz)",
      "join_room_by_link(text)",
      "peek_invite_link(text)",
      "close_room(uuid)",
      "transfer_room_ownership(uuid, uuid)",
      "set_member_role(uuid, uuid, text)",
      "list_my_invitations()",
    ]) {
      const result = await db.query<{ ok: boolean }>(`select has_function_privilege('anon', 'public.${fn}', 'execute') as ok`);
      expect(result.rows[0]?.ok, fn).toBe(false);
    }
    expect(await errorCode(() => asAnon(() => db.query(`select * from public.discover_rooms()`)))).toBe("42501");
  });
});

describe("creating and editing rooms", () => {
  it("stores the details chosen at creation", async () => {
    const roomId = await createRoom(host, { description: "Friday night\nsynth and chill", maxMembers: 8, invitePolicy: "members", linksEnabled: false, modsCanRemove: false, isPrivate: false });
    expect(await roomRow(roomId)).toMatchObject({ description: "Friday night\nsynth and chill", max_members: 8, invite_policy: "members", links_enabled: false, mods_can_remove: false });
  });

  it("refuses details that are not allowed", async () => {
    expect(await errorCode(() => createRoom(host, { description: "x".repeat(281) }))).toBe("23514");
    expect(await errorCode(() => createRoom(host, { description: "bad\u0007text" }))).toBe("23514");
    expect(await errorCode(() => createRoom(host, { maxMembers: 1 }))).toBe("23514");
    expect(await errorCode(() => createRoom(host, { maxMembers: 51 }))).toBe("23514");
    expect(await errorCode(() => createRoom(host, { invitePolicy: "everyone" as "members" }))).toBe("23514");
  });

  it("does not let a room point its cover at another room's folder", async () => {
    const one = await createRoom(host);
    const two = await createRoom(host);
    const own = `${one}/${crypto.randomUUID()}.png`;
    await q(host, `update public.rooms set cover_path = $2 where id = $1`, [one, own]);
    expect((await roomRow(one)).cover_path).toBe(own);
    expect(await errorCode(() => q(host, `update public.rooms set cover_path = $2 where id = $1`, [one, `${two}/${crypto.randomUUID()}.png`]))).toBe("23514");
  });

  it("lets the host edit the details, and nobody else", async () => {
    const roomId = await privateRoom();
    const edit = (userId: string) => q<{ id: string }>(userId, `update public.rooms set description = 'changed', max_members = 20 where id = $1 returning id`, [roomId]);
    expect((await edit(host)).rows).toHaveLength(1);
    expect((await edit(mod)).rows).toHaveLength(0);
    expect((await edit(member)).rows).toHaveLength(0);
    expect((await edit(stranger)).rows).toHaveLength(0);
    expect(await roomRow(roomId)).toMatchObject({ description: "changed", max_members: 20 });
  });

  it("does not let anyone change the status, the host or the music source directly", async () => {
    const roomId = await createRoom(host);
    expect(await errorCode(() => q(host, `update public.rooms set status = 'closed', closed_at = now() where id = $1`, [roomId]))).toBe("42501");
    expect(await errorCode(() => q(host, `update public.rooms set host_id = $2 where id = $1`, [roomId, member]))).toBe("42501");
    expect(await errorCode(() => q(host, `update public.rooms set music_source = 'youtube' where id = $1`, [roomId]))).toBe("42501");
    expect(await errorCode(() => q(host, `insert into public.rooms (host_id, name, category, is_private, music_source, status) values ($1, 'Sneaky room', 'Music', false, 'spotify', 'closed')`, [host]))).toBe("42501");
  });

  it("refuses a capacity below the number of people already inside", async () => {
    const roomId = await privateRoom();
    expect(await errorMessage(() => q(host, `update public.rooms set max_members = 2 where id = $1`, [roomId]))).toContain("capacity_below_members");
    await q(host, `update public.rooms set max_members = 3 where id = $1`, [roomId]);
    expect((await roomRow(roomId)).max_members).toBe(3);
  });

  it("keeps YouTube rooms private whatever is edited", async () => {
    const roomId = await createRoom(host, { source: "youtube" });
    expect(await errorCode(() => q(host, `update public.rooms set is_private = false where id = $1`, [roomId]))).toBe("23514");
  });

  it("lets the host make a private room public, and back", async () => {
    const roomId = await createRoom(host, { isPrivate: true });
    await q(host, `update public.rooms set is_private = false where id = $1`, [roomId]);
    expect((await q(stranger, `select id from public.rooms where id = $1`, [roomId])).rows).toHaveLength(1);
    await q(host, `update public.rooms set is_private = true where id = $1`, [roomId]);
    expect((await q(stranger, `select id from public.rooms where id = $1`, [roomId])).rows).toHaveLength(0);
  });
});

describe("discovering public rooms", () => {
  const tag = () => `zq${Math.random().toString(36).slice(2, 8)}`;
  const sleep = () => db.query(`select pg_sleep(0.003)`);

  async function discover(userId: string, args: { query?: string | null; source?: string | null; sort?: string; limit?: number; offset?: number }) {
    const result = await q<{ id: string; name: string; member_count: number; max_members: number; has_space: boolean; is_member: boolean; host_display_name: string; total_count: number; description: string | null }>(
      userId,
      `select * from public.discover_rooms($1, $2, $3, $4, $5)`,
      [args.query ?? null, args.source ?? null, args.sort ?? "newest", args.limit ?? 12, args.offset ?? 0],
    );
    return result.rows;
  }

  it("shows public open rooms with their host, head-count and space, and never private or closed ones", async () => {
    const t = tag();
    const open = await createRoom(host, { isPrivate: false, name: `${t} open`, description: "hello" });
    await createRoom(host, { isPrivate: true, name: `${t} private` });
    const closed = await createRoom(host, { isPrivate: false, name: `${t} closed` });
    await q(host, `select public.close_room($1)`, [closed]);

    const rows = await discover(stranger, { query: t });
    expect(rows.map((row) => row.id)).toEqual([open]);
    expect(rows[0]).toMatchObject({ host_display_name: "Host Person", member_count: 1, max_members: 50, has_space: true, is_member: false, description: "hello" });
  });

  it("searches by name without caring about case, and treats % and _ as plain characters", async () => {
    const t = tag();
    await createRoom(host, { isPrivate: false, name: `${t} Chill Beats` });
    await createRoom(host, { isPrivate: false, name: `${t} 100% sure` });
    expect((await discover(stranger, { query: `${t} chill` })).map((row) => row.name)).toEqual([`${t} Chill Beats`]);
    expect((await discover(stranger, { query: `${t} 100%` })).map((row) => row.name)).toEqual([`${t} 100% sure`]);
    expect(await discover(stranger, { query: `${t}%sure` })).toEqual([]);
    expect(await discover(stranger, { query: `%${t}` })).toEqual([]);
    expect(await discover(stranger, { query: `${t}_chill` })).toEqual([]);
  });

  it("filters by music source", async () => {
    const t = tag();
    await createRoom(host, { isPrivate: false, source: "spotify", name: `${t} spotify` });
    await createRoom(host, { isPrivate: false, source: "sonora", name: `${t} sonora` });
    expect((await discover(stranger, { query: t, source: "spotify" })).map((row) => row.name)).toEqual([`${t} spotify`]);
    expect((await discover(stranger, { query: t, source: "sonora" })).map((row) => row.name)).toEqual([`${t} sonora`]);
    expect(await discover(stranger, { query: t, source: "youtube" })).toEqual([]);
    expect(await discover(stranger, { query: t, source: "" })).toHaveLength(2);
  });

  it("sorts by newest, or by most people inside", async () => {
    const t = tag();
    const a = await createRoom(host, { isPrivate: false, name: `${t} A` });
    await sleep();
    const b = await createRoom(host, { isPrivate: false, name: `${t} B` });
    await sleep();
    const c = await createRoom(host, { isPrivate: false, name: `${t} C` });
    await seat(a, member);
    await seat(a, friend);
    await seat(c, member);
    expect((await discover(stranger, { query: t, sort: "newest" })).map((row) => row.id)).toEqual([c, b, a]);
    expect((await discover(stranger, { query: t, sort: "active" })).map((row) => row.id)).toEqual([a, c, b]);
  });

  it("pages through results and reports the total", async () => {
    const t = tag();
    for (let i = 0; i < 5; i += 1) {
      await createRoom(host, { isPrivate: false, name: `${t} room ${i}` });
      await sleep();
    }
    const first = await discover(stranger, { query: t, limit: 2, offset: 0 });
    const second = await discover(stranger, { query: t, limit: 2, offset: 2 });
    const third = await discover(stranger, { query: t, limit: 2, offset: 4 });
    expect([first.length, second.length, third.length]).toEqual([2, 2, 1]);
    expect(first[0]?.total_count).toBe(5);
    expect(new Set([...first, ...second, ...third].map((row) => row.id)).size).toBe(5);
  });

  it("says when a room is full, and when you are already in it", async () => {
    const t = tag();
    const roomId = await createRoom(host, { isPrivate: false, name: `${t} tiny`, maxMembers: 2 });
    await joinRoom(member, roomId);
    expect((await discover(stranger, { query: t }))[0]).toMatchObject({ has_space: false, member_count: 2, is_member: false });
    expect((await discover(member, { query: t }))[0]).toMatchObject({ is_member: true });
  });

  it("caps the page size", async () => {
    const t = tag();
    // A person can host 10 rooms, so spread the 26 rooms over three hosts.
    const hosts = [host, mod, member];
    for (let i = 0; i < 26; i += 1) await createRoom(hosts[i % 3]!, { isPrivate: false, name: `${t} many ${i}` });
    expect((await discover(stranger, { query: t, limit: 1000 })).length).toBe(24);
    expect((await discover(stranger, { query: t, limit: 0 })).length).toBe(1);
  }, 20000);
});

describe("joining and leaving", () => {
  it("lets anyone join a public room once, and counts them", async () => {
    const roomId = await createRoom(host, { isPrivate: false });
    await joinRoom(member, roomId);
    await joinRoom(member, roomId);
    const count = await db.query<{ n: number }>(`select count(*)::int as n from public.room_members where room_id = $1`, [roomId]);
    expect(count.rows[0]?.n).toBe(2);
  });

  it("makes a private room look the same as a room that does not exist", async () => {
    const roomId = await createRoom(host, { isPrivate: true });
    const privateError = await errorMessage(() => joinRoom(stranger, roomId));
    const missingError = await errorMessage(() => joinRoom(stranger, crypto.randomUUID()));
    expect(privateError).toContain("room_not_found");
    expect(missingError).toContain("room_not_found");
    expect(await roleOf(roomId, stranger)).toBeNull();
  });

  it("stops at the room's capacity, for every way of joining", async () => {
    const roomId = await createRoom(host, { isPrivate: false, maxMembers: 2 });
    await joinRoom(member, roomId);
    expect(await errorMessage(() => joinRoom(stranger, roomId))).toContain("room_full");
    // Someone already inside is not turned away by a full room.
    await expect(joinRoom(member, roomId)).resolves.toBe(roomId);

    const link = await makeLink(host, roomId);
    expect(await errorMessage(() => joinByLink(stranger, link.token))).toContain("room_full");
    await befriend(host, friend);
    const invitation = await invite(host, roomId, friend).catch((error: Error) => error.message);
    expect(String(invitation)).toContain("room_full");
  });

  it("lets a member leave, but never the host", async () => {
    const roomId = await privateRoom();
    const left = await q(member, `delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, member]);
    expect(left.rows).toHaveLength(1);
    const hostLeft = await q(host, `delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, host]);
    expect(hostLeft.rows).toHaveLength(0);
    expect(await roleOf(roomId, host)).toBe("host");
  });

  it("frees a place when someone leaves", async () => {
    const roomId = await createRoom(host, { isPrivate: false, maxMembers: 2 });
    await joinRoom(member, roomId);
    await q(member, `delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, member]);
    await expect(joinRoom(stranger, roomId)).resolves.toBe(roomId);
  });

  it("keeps the old permanent code working for old rooms, unless links are off, the room is closed or full", async () => {
    const roomId = await createRoom(host, { isPrivate: true });
    const code = (await db.query<{ code: string }>(`insert into public.room_invites (room_id) values ($1) returning code`, [roomId])).rows[0]!.code;
    await expect(one<string>(member, `select public.join_room_by_code($1)`, [code])).resolves.toBe(roomId);

    await q(host, `update public.rooms set links_enabled = false where id = $1`, [roomId]);
    expect(await errorMessage(() => one(friend, `select public.join_room_by_code($1)`, [code]))).toContain("invite_not_found");
    await q(host, `update public.rooms set links_enabled = true where id = $1`, [roomId]);

    await q(host, `update public.rooms set max_members = 2 where id = $1`, [roomId]);
    expect(await errorMessage(() => one(friend, `select public.join_room_by_code($1)`, [code]))).toContain("room_full");

    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => one(friend, `select public.join_room_by_code($1)`, [code]))).toContain("room_closed");
  });

  it("lets only the host switch the old code off for good", async () => {
    const roomId = await privateRoom();
    const code = (await db.query<{ code: string }>(`insert into public.room_invites (room_id) values ($1) returning code`, [roomId])).rows[0]!.code;
    expect(await one<boolean>(host, `select public.room_has_old_code($1)`, [roomId])).toBe(true);
    expect(await one<boolean>(member, `select public.room_has_old_code($1)`, [roomId])).toBe(false);
    expect(await errorMessage(() => q(mod, `select public.retire_room_code($1)`, [roomId]))).toContain("not_allowed");
    await q(host, `select public.retire_room_code($1)`, [roomId]);
    expect(await one<boolean>(host, `select public.room_has_old_code($1)`, [roomId])).toBe(false);
    expect(await errorMessage(() => one(friend, `select public.join_room_by_code($1)`, [code]))).toContain("invite_not_found");
  });

  it("gives new rooms no permanent code", async () => {
    const roomId = await createRoom(host, { isPrivate: true });
    const rows = await db.query(`select 1 from public.room_invites where room_id = $1`, [roomId]);
    expect(rows.rows).toHaveLength(0);
  });
});

describe("roles", () => {
  it("lets only the host make a moderator or take it back", async () => {
    const roomId = await privateRoom();
    await q(host, `select public.set_member_role($1, $2, 'co_host')`, [roomId, member]);
    expect(await roleOf(roomId, member)).toBe("co_host");
    await q(host, `select public.set_member_role($1, $2, 'member')`, [roomId, member]);
    expect(await roleOf(roomId, member)).toBe("member");
  });

  it("refuses everyone else, including moderators", async () => {
    const roomId = await privateRoom();
    const sneaky = (userId: string, target: string, role: string) => errorMessage(() => q(userId, `select public.set_member_role($1, $2, $3)`, [roomId, target, role]));
    expect(await sneaky(mod, member, "co_host")).toContain("not_allowed");
    expect(await sneaky(member, member, "co_host")).toContain("not_allowed");
    expect(await sneaky(member, mod, "member")).toContain("not_allowed");
    expect(await sneaky(stranger, member, "co_host")).toContain("not_allowed");
    expect(await roleOf(roomId, member)).toBe("member");
    expect(await roleOf(roomId, mod)).toBe("co_host");
  });

  it("never makes a second host, demotes the host, or changes your own role", async () => {
    const roomId = await privateRoom();
    const attempt = (target: string, role: string) => errorMessage(() => q(host, `select public.set_member_role($1, $2, $3)`, [roomId, target, role]));
    expect(await attempt(member, "host")).toContain("invalid_role");
    expect(await attempt(host, "member")).toContain("not_allowed");
    expect(await attempt(stranger, "co_host")).toContain("not_member");
    expect(await roleOf(roomId, host)).toBe("host");
  });

  it("cannot be escalated by writing the table directly", async () => {
    const roomId = await privateRoom();
    expect(await errorCode(() => q(member, `update public.room_members set role = 'host' where room_id = $1 and user_id = $2`, [roomId, member]))).toBe("42501");
    expect(await errorCode(() => q(member, `update public.room_members set role = 'co_host' where room_id = $1 and user_id = $2`, [roomId, member]))).toBe("42501");
    expect(await errorCode(() => q(stranger, `insert into public.room_members (room_id, user_id, role) values ($1, $2, 'host')`, [roomId, stranger]))).toBe("42501");
    expect(await errorCode(() => q(host, `update public.room_members set role = 'member' where room_id = $1 and user_id = $2`, [roomId, host]))).toBe("42501");
  });

  it("does not change roles in a closed room", async () => {
    const roomId = await privateRoom();
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => q(host, `select public.set_member_role($1, $2, 'co_host')`, [roomId, member]))).toContain("room_closed");
  });
});

describe("removing people", () => {
  const remove = (userId: string, roomId: string, target: string) =>
    q<{ user_id: string }>(userId, `delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, target]);

  it("lets the host remove a moderator or a member, but not the host row", async () => {
    const roomId = await privateRoom();
    expect((await remove(host, roomId, member)).rows).toHaveLength(1);
    expect((await remove(host, roomId, mod)).rows).toHaveLength(1);
    expect((await remove(host, roomId, host)).rows).toHaveLength(0);
  });

  it("lets a moderator remove an ordinary member only, and only if the host allows it", async () => {
    const roomId = await privateRoom();
    const other = await signUp("Another Moderator");
    await seat(roomId, other, "co_host");
    expect((await remove(mod, roomId, other)).rows).toHaveLength(0);
    expect((await remove(mod, roomId, host)).rows).toHaveLength(0);
    expect((await remove(mod, roomId, member)).rows).toHaveLength(1);

    const strict = await privateRoom({ modsCanRemove: false });
    expect((await remove(mod, strict, member)).rows).toHaveLength(0);
    expect(await roleOf(strict, member)).toBe("member");
  });

  it("does not let a member remove anyone else, and a stranger remove no one", async () => {
    const roomId = await privateRoom();
    expect((await remove(member, roomId, mod)).rows).toHaveLength(0);
    expect((await remove(member, roomId, host)).rows).toHaveLength(0);
    expect((await remove(stranger, roomId, member)).rows).toHaveLength(0);
    expect(await roleOf(roomId, member)).toBe("member");
  });

  it("does not touch a person from another room", async () => {
    const roomId = await privateRoom();
    const otherRoom = await createRoom(stranger, { isPrivate: true });
    await seat(otherRoom, friend);
    expect((await remove(host, otherRoom, friend)).rows).toHaveLength(0);
    expect(await roleOf(otherRoom, friend)).toBe("member");
    expect(roomId).toBeTruthy();
  });
});

describe("transferring ownership", () => {
  const transfer = (userId: string, roomId: string, to: string) => q(userId, `select public.transfer_room_ownership($1, $2)`, [roomId, to]);

  it("hands the room to another member and makes the old host a moderator", async () => {
    const roomId = await privateRoom();
    await transfer(host, roomId, member);
    expect(await roleOf(roomId, member)).toBe("host");
    expect(await roleOf(roomId, host)).toBe("co_host");
    expect((await roomRow(roomId)).host_id).toBe(member);
    const hosts = await db.query<{ n: number }>(`select count(*)::int as n from public.room_members where room_id = $1 and role = 'host'`, [roomId]);
    expect(hosts.rows[0]?.n).toBe(1);
  });

  it("moves the host's powers with it", async () => {
    const roomId = await privateRoom();
    await transfer(host, roomId, member);
    const edit = (userId: string) => q(userId, `update public.rooms set description = 'mine now' where id = $1 returning id`, [roomId]);
    expect((await edit(member)).rows).toHaveLength(1);
    expect((await edit(host)).rows).toHaveLength(0);
    expect(await errorMessage(() => transfer(host, roomId, mod))).toContain("not_allowed");
    expect((await q(host, `delete from public.rooms where id = $1 returning id`, [roomId])).rows).toHaveLength(0);
    expect((await q(member, `delete from public.rooms where id = $1 returning id`, [roomId])).rows).toHaveLength(1);
  });

  it("refuses anyone but the host, a stranger as the new host, yourself, and a closed room", async () => {
    const roomId = await privateRoom();
    expect(await errorMessage(() => transfer(mod, roomId, mod))).toContain("not_allowed");
    expect(await errorMessage(() => transfer(member, roomId, member))).toContain("not_allowed");
    expect(await errorMessage(() => transfer(stranger, roomId, stranger))).toContain("not_allowed");
    expect(await errorMessage(() => transfer(host, roomId, stranger))).toContain("not_member");
    expect(await errorMessage(() => transfer(host, roomId, host))).toContain("not_member");
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => transfer(host, roomId, member))).toContain("room_closed");
    expect(await roleOf(roomId, host)).toBe("host");
  });

  it("refuses to hand a room to someone who already hosts 10 rooms", async () => {
    const roomId = await privateRoom();
    for (let i = 0; i < 10; i += 1) await createRoom(member, { isPrivate: true });
    expect(await errorMessage(() => transfer(host, roomId, member))).toContain("too_many_rooms");
    expect(await roleOf(roomId, host)).toBe("host");
  });

  it("lets the old host leave afterwards", async () => {
    const roomId = await privateRoom();
    await transfer(host, roomId, member);
    const left = await q(host, `delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, host]);
    expect(left.rows).toHaveLength(1);
  });
});

describe("closing a room", () => {
  it("makes the room read-only, keeps its people, and refuses new members", async () => {
    const roomId = await createRoom(host, { isPrivate: false });
    await joinRoom(member, roomId);
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await roomRow(roomId)).toMatchObject({ status: "closed" });
    expect((await roomRow(roomId)).closed_at).not.toBeNull();
    expect(await roleOf(roomId, member)).toBe("member");
    expect(await errorMessage(() => joinRoom(stranger, roomId))).toContain("room_closed");
  });

  it("lets only the host close it, once", async () => {
    const roomId = await privateRoom();
    for (const person of [mod, member, stranger]) {
      expect(await errorMessage(() => q(person, `select public.close_room($1)`, [roomId]))).toContain("not_allowed");
    }
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => q(host, `select public.close_room($1)`, [roomId]))).toContain("room_closed");
  });

  it("refuses edits, new songs and playback changes in a closed room", async () => {
    const roomId = await createRoom(host, { source: "youtube" });
    await seat(roomId, member);
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => q(host, `update public.rooms set description = 'late' where id = $1`, [roomId]))).toContain("room_closed");
    expect(await errorCode(() => q(member, `insert into public.room_queue_items (room_id, provider, provider_item_id, added_by) values ($1, 'youtube', 'dQw4w9WgXcQ', $2)`, [roomId, member]))).toBe("42501");
    const state = await q(host, `update public.room_playback_state set revision = 1, status = 'playing' where room_id = $1 returning room_id`, [roomId]);
    expect(state.rows).toHaveLength(0);
  });

  it("takes the room out of discovery and cancels waiting invitations and links", async () => {
    const roomId = await privateRoom();
    await befriend(host, friend);
    const invitation = await invite(host, roomId, friend);
    const link = await makeLink(host, roomId);
    await q(host, `select public.close_room($1)`, [roomId]);
    const status = await db.query<{ status: string }>(`select status from public.room_invitations where id = $1`, [invitation]);
    expect(status.rows[0]?.status).toBe("revoked");
    const revoked = await db.query<{ revoked_at: string | null }>(`select revoked_at from public.room_invite_links where id = $1`, [link.id]);
    expect(revoked.rows[0]?.revoked_at).not.toBeNull();
    expect(await errorMessage(() => respond(friend, invitation, true))).toContain("invitation_not_found");
    expect(await errorMessage(() => joinByLink(stranger, link.token))).toContain("room_closed");
    expect((await q(friend, `select * from public.list_my_invitations()`)).rows).toHaveLength(0);
  });

  it("still lets people leave, and the host delete a closed room", async () => {
    const roomId = await privateRoom();
    await q(host, `select public.close_room($1)`, [roomId]);
    expect((await q(member, `delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, member])).rows).toHaveLength(1);
    expect((await q(host, `delete from public.rooms where id = $1 returning id`, [roomId])).rows).toHaveLength(1);
  });
});

describe("invitations to a friend", () => {
  it("lets the host invite a friend, and shows it to the friend and the room's managers only", async () => {
    const roomId = await privateRoom();
    await befriend(host, friend);
    const id = await invite(host, roomId, friend);
    const inbox = await q<{ id: string; room_name: string; state: string; inviter_display_name: string }>(friend, `select * from public.list_my_invitations()`);
    expect(inbox.rows).toMatchObject([{ id, state: "pending", inviter_display_name: "Host Person" }]);
    expect((await q(stranger, `select * from public.list_my_invitations()`)).rows).toEqual([]);

    const forRoom = (userId: string) => q<{ id: string; state: string }>(userId, `select * from public.list_room_invitations($1)`, [roomId]);
    expect((await forRoom(host)).rows).toMatchObject([{ id, state: "pending" }]);
    expect((await forRoom(mod)).rows).toHaveLength(1);
    expect((await forRoom(member)).rows).toHaveLength(0);
    expect((await forRoom(stranger)).rows).toHaveLength(0);
  });

  it("only invites friends, never strangers or yourself", async () => {
    const roomId = await privateRoom();
    expect(await errorMessage(() => invite(host, roomId, stranger))).toContain("not_friends");
    expect(await errorMessage(() => invite(host, roomId, host))).toContain("invalid_invitee");
    expect(await errorMessage(() => invite(host, roomId, crypto.randomUUID()))).toContain("not_friends");
  });

  it("follows the room's setting for who may invite", async () => {
    for (const [policy, allowed] of [
      ["host_only", { host: true, mod: false, member: false }],
      ["managers", { host: true, mod: true, member: false }],
      ["members", { host: true, mod: true, member: true }],
    ] as const) {
      const roomId = await privateRoom({ invitePolicy: policy });
      const target = await signUp("Target Person");
      for (const person of [host, mod, member]) await befriend(person, target);
      for (const [name, person] of [["host", host], ["mod", mod], ["member", member]] as const) {
        const result = await errorMessage(() => invite(person, roomId, target));
        if (allowed[name]) {
          expect(result, `${policy}/${name}`).toBeNull();
          await q(host, `select public.revoke_invitation(id) from public.room_invitations where room_id = $1 and invitee_id = $2 and status = 'pending'`, [roomId, target]);
        } else {
          expect(result, `${policy}/${name}`).toContain("not_allowed");
        }
      }
    }
  });

  it("does not let someone outside the room invite anyone, and tells them nothing about it", async () => {
    const roomId = await privateRoom();
    await befriend(stranger, friend);
    expect(await errorMessage(() => invite(stranger, roomId, friend))).toContain("room_not_found");
  });

  it("refuses an invitation to someone already inside, a second one, one to a closed room, and a signed-out caller", async () => {
    const roomId = await privateRoom();
    await befriend(host, member);
    await befriend(host, friend);
    expect(await errorMessage(() => invite(host, roomId, member))).toContain("already_member");
    await invite(host, roomId, friend);
    expect(await errorMessage(() => invite(host, roomId, friend))).toContain("already_invited");
    expect(await errorMessage(() => db.query(`select public.invite_to_room($1, $2)`, [roomId, friend]))).toContain("not_signed_in");
    await q(host, `select public.close_room($1)`, [roomId]);
    const second = await signUp("Second Friend");
    await befriend(host, second);
    expect(await errorMessage(() => invite(host, roomId, second))).toContain("room_closed");
  });

  it("stops at 50 invitations waiting in one room", async () => {
    const roomId = await createRoom(host, { isPrivate: true });
    const people = (
      await db.query<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data)
         select 'inv' || g || '-' || substr(md5(random()::text), 1, 8) || '@example.com', '{"full_name":"Invitee"}'::jsonb
         from generate_series(1, 51) g returning id`,
      )
    ).rows.map((row) => row.id);
    await db.query(`insert into public.friendships (requester_id, addressee_id, status) select $1, id, 'accepted' from unnest($2::uuid[]) as id`, [host, people]);
    for (const person of people.slice(0, 50)) await invite(host, roomId, person);
    expect(await errorMessage(() => invite(host, roomId, people[50]!))).toContain("too_many_invitations");
  }, 30000);

  it("is not writable directly, and strangers cannot read it", async () => {
    const roomId = await privateRoom();
    await befriend(host, friend);
    const id = await invite(host, roomId, friend);
    expect(await errorCode(() => q(host, `insert into public.room_invitations (room_id, inviter_id, invitee_id) values ($1, $2, $3)`, [roomId, host, stranger]))).toBe("42501");
    expect(await errorCode(() => q(friend, `update public.room_invitations set status = 'accepted' where id = $1`, [id]))).toBe("42501");
    expect((await q(stranger, `select id from public.room_invitations where id = $1`, [id])).rows).toHaveLength(0);
    expect((await q(friend, `select id from public.room_invitations where id = $1`, [id])).rows).toHaveLength(1);
    expect((await q(member, `select id from public.room_invitations where id = $1`, [id])).rows).toHaveLength(0);
  });
});

describe("answering an invitation", () => {
  async function pending() {
    const roomId = await privateRoom();
    await befriend(host, friend);
    const id = await invite(host, roomId, friend);
    return { roomId, id };
  }

  it("lets the invited person accept, which puts them in the private room", async () => {
    const { roomId, id } = await pending();
    expect((await q(friend, `select id from public.rooms where id = $1`, [roomId])).rows).toHaveLength(0);
    expect(await respond(friend, id, true)).toBe("accepted");
    expect(await roleOf(roomId, friend)).toBe("member");
    expect((await q(friend, `select id from public.rooms where id = $1`, [roomId])).rows).toHaveLength(1);
    expect(await errorMessage(() => respond(friend, id, true))).toContain("invitation_not_found");
    expect((await q(friend, `select * from public.list_my_invitations()`)).rows).toHaveLength(0);
  });

  it("lets only the invited person answer", async () => {
    const { roomId, id } = await pending();
    for (const person of [host, mod, member, stranger]) {
      expect(await errorMessage(() => respond(person, id, true))).toContain("invitation_not_found");
    }
    expect(await roleOf(roomId, friend)).toBeNull();
  });

  it("lets them decline, and be invited again afterwards", async () => {
    const { roomId, id } = await pending();
    expect(await respond(friend, id, false)).toBe("declined");
    expect(await roleOf(roomId, friend)).toBeNull();
    const again = await invite(host, roomId, friend);
    expect(again).not.toBe(id);
    expect(await respond(friend, again, true)).toBe("accepted");
  });

  it("treats an invitation past its time as expired: shown as expired, refused, and replaceable", async () => {
    const { roomId, id } = await pending();
    await db.query(`update public.room_invitations set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id = $1`, [id]);
    const listed = await q<{ state: string }>(friend, `select state from public.list_my_invitations()`);
    expect(listed.rows).toEqual([{ state: "expired" }]);
    expect((await q<{ state: string }>(host, `select state from public.list_room_invitations($1)`, [roomId])).rows).toEqual([{ state: "expired" }]);
    expect(await respond(friend, id, true)).toBe("expired");
    expect(await roleOf(roomId, friend)).toBeNull();
    const stored = await db.query<{ status: string }>(`select status from public.room_invitations where id = $1`, [id]);
    expect(stored.rows[0]?.status).toBe("expired");

    // A fresh invitation can be sent, even if the old one was never answered.
    const second = await signUp("Second Friend");
    await befriend(host, second);
    const old = await invite(host, roomId, second);
    await db.query(`update public.room_invitations set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id = $1`, [old]);
    await expect(invite(host, roomId, second)).resolves.not.toBe(old);
  });

  it("lets the person tidy away an invitation that ran out, but never accept it", async () => {
    const { roomId, id } = await pending();
    await db.query(`update public.room_invitations set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id = $1`, [id]);
    expect(await respond(friend, id, true)).toBe("expired");
    expect(await respond(friend, id, true)).toBe("expired");
    expect((await q(friend, `select * from public.list_my_invitations()`)).rows).toHaveLength(1);
    expect(await respond(friend, id, false)).toBe("declined");
    expect((await q(friend, `select * from public.list_my_invitations()`)).rows).toHaveLength(0);
    expect(await roleOf(roomId, friend)).toBeNull();
  });

  it("forgets expired invitations after a week", async () => {
    const { id } = await pending();
    await db.query(`update public.room_invitations set created_at = now() - interval '20 days', expires_at = now() - interval '10 days' where id = $1`, [id]);
    expect((await q(friend, `select * from public.list_my_invitations()`)).rows).toHaveLength(0);
  });

  it("refuses to accept into a room that filled up, and keeps the invitation waiting", async () => {
    const roomId = await createRoom(host, { isPrivate: true, maxMembers: 3 });
    await seat(roomId, member);
    await befriend(host, friend);
    const id = await invite(host, roomId, friend);
    await seat(roomId, stranger);
    expect(await errorMessage(() => respond(friend, id, true))).toContain("room_full");
    const stored = await db.query<{ status: string }>(`select status from public.room_invitations where id = $1`, [id]);
    expect(stored.rows[0]?.status).toBe("pending");
  });

  it("lets the sender, the host or a moderator take an invitation back, but not a plain member", async () => {
    const roomId = await privateRoom({ invitePolicy: "members" });
    await befriend(member, friend);
    const id = await invite(member, roomId, friend);
    const third = await signUp("Third Friend");
    await befriend(host, third);
    const idTwo = await invite(host, roomId, third);

    const other = await signUp("Other Member");
    await seat(roomId, other);
    expect(await errorMessage(() => q(other, `select public.revoke_invitation($1)`, [id]))).toContain("invitation_not_found");
    expect(await errorMessage(() => q(member, `select public.revoke_invitation($1)`, [idTwo]))).toContain("invitation_not_found");

    await q(member, `select public.revoke_invitation($1)`, [id]);
    await q(mod, `select public.revoke_invitation($1)`, [idTwo]);
    expect(await errorMessage(() => respond(friend, id, true))).toContain("invitation_not_found");
    expect(await errorMessage(() => respond(third, idTwo, true))).toContain("invitation_not_found");
    expect(await roleOf(roomId, friend)).toBeNull();
  });

  it("lets the host revoke an invitation someone else sent", async () => {
    const roomId = await privateRoom({ invitePolicy: "members" });
    await befriend(member, friend);
    const id = await invite(member, roomId, friend);
    await q(host, `select public.revoke_invitation($1)`, [id]);
    expect(await errorMessage(() => respond(friend, id, true))).toContain("invitation_not_found");
  });

  it("is removed with the room, and with the accounts involved", async () => {
    const { roomId, id } = await pending();
    await q(host, `delete from public.rooms where id = $1`, [roomId]);
    const gone = await db.query(`select 1 from public.room_invitations where id = $1`, [id]);
    expect(gone.rows).toHaveLength(0);
  });
});

describe("invitation links", () => {
  it("stores only the hash of the token, never the token", async () => {
    const roomId = await privateRoom();
    const link = await makeLink(host, roomId);
    const stored = await db.query<{ token_hash: string }>(`select token_hash from public.room_invite_links where id = $1`, [link.id]);
    expect(stored.rows[0]?.token_hash).toBe(link.hash);
    expect(stored.rows[0]?.token_hash).not.toContain(link.token);
    const everything = await db.query<{ blob: string }>(`select row_to_json(l)::text as blob from public.room_invite_links l where id = $1`, [link.id]);
    expect(everything.rows[0]?.blob).not.toContain(link.token);
  });

  it("lets a stranger join with a valid link, and counts the use", async () => {
    const roomId = await privateRoom();
    const link = await makeLink(host, roomId, { maxUses: 3 });
    await expect(joinByLink(stranger, link.token)).resolves.toBe(roomId);
    expect(await roleOf(roomId, stranger)).toBe("member");
    const used = await db.query<{ use_count: number }>(`select use_count from public.room_invite_links where id = $1`, [link.id]);
    expect(used.rows[0]?.use_count).toBe(1);
  });

  it("spends no use when someone already inside clicks it again", async () => {
    const roomId = await privateRoom();
    const link = await makeLink(host, roomId, { maxUses: 1 });
    await joinByLink(stranger, link.token);
    await expect(joinByLink(stranger, link.token)).resolves.toBe(roomId);
    await expect(joinByLink(member, link.token)).resolves.toBe(roomId);
    const used = await db.query<{ use_count: number }>(`select use_count from public.room_invite_links where id = $1`, [link.id]);
    expect(used.rows[0]?.use_count).toBe(1);
  });

  it("works once for a single-use link, and only for the number of uses chosen", async () => {
    const roomId = await privateRoom();
    const single = await makeLink(host, roomId, { maxUses: 1 });
    await joinByLink(stranger, single.token);
    expect(await errorMessage(() => joinByLink(friend, single.token))).toContain("link_used_up");
    expect(await roleOf(roomId, friend)).toBeNull();

    const two = await makeLink(host, roomId, { maxUses: 2 });
    await joinByLink(friend, two.token);
    const late = await signUp("Late Person");
    const later = await signUp("Later Person");
    await joinByLink(late, two.token);
    expect(await errorMessage(() => joinByLink(later, two.token))).toContain("link_used_up");
  });

  it("refuses an expired link, a revoked link, a link when links are off, and a closed room", async () => {
    const roomId = await privateRoom();
    const expired = await makeLink(host, roomId);
    await db.query(`update public.room_invite_links set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id = $1`, [expired.id]);
    expect(await errorMessage(() => joinByLink(stranger, expired.token))).toContain("link_expired");

    const revoked = await makeLink(host, roomId);
    await q(host, `select public.revoke_invite_link($1)`, [revoked.id]);
    expect(await errorMessage(() => joinByLink(stranger, revoked.token))).toContain("link_revoked");

    const off = await makeLink(host, roomId);
    await q(host, `update public.rooms set links_enabled = false where id = $1`, [roomId]);
    expect(await errorMessage(() => joinByLink(stranger, off.token))).toContain("link_revoked");
    await q(host, `update public.rooms set links_enabled = true where id = $1`, [roomId]);
    await expect(joinByLink(stranger, off.token)).resolves.toBe(roomId);

    const closing = await makeLink(host, roomId);
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => joinByLink(friend, closing.token))).toContain("room_closed");
  });

  it("knows nothing about a made-up token, and cannot be fed anything but a hash", async () => {
    expect(await errorMessage(() => joinByLink(stranger, newToken()))).toContain("link_not_found");
    expect(await errorMessage(() => one(stranger, `select public.join_room_by_link($1)`, ["not-a-hash"]))).toContain("link_not_found");
    expect(await errorMessage(() => one(stranger, `select public.join_room_by_link($1)`, [null]))).toContain("link_not_found");
    const roomId = await privateRoom();
    const link = await makeLink(host, roomId);
    // The raw token is not the hash: handing the database the token itself never works.
    expect(await errorMessage(() => one(stranger, `select public.join_room_by_link($1)`, [link.token]))).toContain("link_not_found");
    expect(await errorMessage(() => db.query(`select public.join_room_by_link($1)`, [link.hash]))).toContain("not_signed_in");
  });

  it("is made only by those the room allows, and refuses bad settings", async () => {
    const hostOnly = await privateRoom({ invitePolicy: "host_only" });
    expect(await errorMessage(() => makeLink(mod, hostOnly))).toContain("not_allowed");
    expect(await errorMessage(() => makeLink(member, hostOnly))).toContain("not_allowed");
    await expect(makeLink(host, hostOnly)).resolves.toBeDefined();

    const managers = await privateRoom({ invitePolicy: "managers" });
    await expect(makeLink(mod, managers)).resolves.toBeDefined();
    expect(await errorMessage(() => makeLink(member, managers))).toContain("not_allowed");

    const members = await privateRoom({ invitePolicy: "members" });
    await expect(makeLink(member, members)).resolves.toBeDefined();
    expect(await errorMessage(() => makeLink(stranger, members))).toContain("room_not_found");

    const bad = (hash: string, uses: number, when: string) => errorMessage(() => one(host, `select public.create_invite_link($1, $2, $3, $4)`, [members, hash, uses, when]));
    expect(await bad("short", 5, inHours(2))).toContain("invalid_link");
    expect(await bad(sha("x"), 0, inHours(2))).toContain("invalid_link");
    expect(await bad(sha("x"), 101, inHours(2))).toContain("invalid_link");
    expect(await bad(sha("x"), 5, inHours(-1))).toContain("invalid_link");
    expect(await bad(sha("x"), 5, inHours(24 * 31))).toContain("invalid_link");
  });

  it("refuses a link when the room has links switched off, or is closed, and stops at 20 active links", async () => {
    const off = await privateRoom({ linksEnabled: false });
    expect(await errorMessage(() => makeLink(host, off))).toContain("links_disabled");

    const many = await privateRoom();
    for (let i = 0; i < 20; i += 1) await makeLink(host, many);
    expect(await errorMessage(() => makeLink(host, many))).toContain("too_many_links");

    const closed = await privateRoom();
    await q(host, `select public.close_room($1)`, [closed]);
    expect(await errorMessage(() => makeLink(host, closed))).toContain("room_closed");
  });

  it("lists links without the token or hash: managers see all, others only their own", async () => {
    const roomId = await privateRoom({ invitePolicy: "members" });
    const byHost = await makeLink(host, roomId);
    const byMember = await makeLink(member, roomId);
    const list = (userId: string) => q<{ id: string; state: string; use_count: number; max_uses: number; creator_display_name: string }>(userId, `select * from public.list_room_invite_links($1)`, [roomId]);

    expect((await list(host)).rows.map((row) => row.id).sort()).toEqual([byHost.id, byMember.id].sort());
    expect((await list(mod)).rows).toHaveLength(2);
    expect((await list(member)).rows.map((row) => row.id)).toEqual([byMember.id]);
    expect((await list(stranger)).rows).toEqual([]);

    const columns = (await q(host, `select * from public.list_room_invite_links($1)`, [roomId])).fields.map((field) => field.name);
    expect(columns).toEqual(["id", "created_by", "creator_display_name", "max_uses", "use_count", "created_at", "expires_at", "revoked_at", "state"]);
    expect((await list(host)).rows.every((row) => row.state === "active")).toBe(true);
  });

  it("reports whether each link is active, used up, expired or revoked", async () => {
    const roomId = await privateRoom();
    const used = await makeLink(host, roomId, { maxUses: 1 });
    await joinByLink(stranger, used.token);
    const expired = await makeLink(host, roomId);
    await db.query(`update public.room_invite_links set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id = $1`, [expired.id]);
    const revoked = await makeLink(host, roomId);
    await q(host, `select public.revoke_invite_link($1)`, [revoked.id]);
    const live = await makeLink(host, roomId);
    const states = Object.fromEntries((await q<{ id: string; state: string }>(host, `select id, state from public.list_room_invite_links($1)`, [roomId])).rows.map((row) => [row.id, row.state]));
    expect(states).toMatchObject({ [used.id]: "used_up", [expired.id]: "expired", [revoked.id]: "revoked", [live.id]: "active" });
  });

  it("lets the maker or a manager revoke a link, but not an ordinary member or an outsider", async () => {
    const roomId = await privateRoom({ invitePolicy: "members" });
    const link = await makeLink(member, roomId);
    const other = await signUp("Other Member");
    await seat(roomId, other);
    expect(await errorMessage(() => q(other, `select public.revoke_invite_link($1)`, [link.id]))).toContain("link_not_found");
    expect(await errorMessage(() => q(stranger, `select public.revoke_invite_link($1)`, [link.id]))).toContain("link_not_found");
    await q(mod, `select public.revoke_invite_link($1)`, [link.id]);
    expect(await errorMessage(() => joinByLink(stranger, link.token))).toContain("link_revoked");
    expect(await errorMessage(() => q(mod, `select public.revoke_invite_link($1)`, [link.id]))).toContain("link_not_found");
  });

  it("previews a valid link for a signed-in person without revealing more than the room's face", async () => {
    const roomId = await privateRoom();
    await q(host, `update public.rooms set description = 'secret plans', name = 'Visible name' where id = $1`, [roomId]);
    const link = await makeLink(host, roomId, { maxUses: 1 });
    const peek = (hash: string, userId = stranger) => q<Record<string, unknown>>(userId, `select * from public.peek_invite_link($1)`, [hash]);
    const row = (await peek(link.hash)).rows[0]!;
    expect(Object.keys(row).sort()).toEqual(["max_members", "member_count", "music_source", "room_cover_path", "room_id", "room_name", "state"]);
    expect(row).toMatchObject({ room_name: "Visible name", state: "valid" });
    expect((await peek(sha("nothing"))).rows).toHaveLength(0);
    await joinByLink(stranger, link.token);
    expect(((await peek(link.hash, friend)).rows[0] as { state: string }).state).toBe("used_up");
  });

  it("is removed with its room", async () => {
    const roomId = await privateRoom();
    const link = await makeLink(host, roomId);
    await q(host, `delete from public.rooms where id = $1`, [roomId]);
    expect((await db.query(`select 1 from public.room_invite_links where id = $1`, [link.id])).rows).toHaveLength(0);
  });
});

describe("the activity list", () => {
  it("records joins, leaves, removals, role changes, a transfer, edits and closing", async () => {
    const roomId = await createRoom(host, { isPrivate: false });
    await joinRoom(member, roomId);
    await joinRoom(friend, roomId);
    await q(host, `select public.set_member_role($1, $2, 'co_host')`, [roomId, member]);
    await q(friend, `delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, friend]);
    await joinRoom(stranger, roomId);
    await q(host, `delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, stranger]);
    await q(host, `update public.rooms set description = 'new' where id = $1`, [roomId]);
    await q(host, `select public.transfer_room_ownership($1, $2)`, [roomId, member]);
    await q(member, `select public.close_room($1)`, [roomId]);

    expect((await events(roomId)).map((event) => event.kind)).toEqual([
      "joined", "joined", "role_changed", "left", "joined", "removed", "settings_updated", "host_transferred", "closed",
    ]);
    const all = await events(roomId);
    expect(all[2]).toMatchObject({ actor_id: host, subject_id: member, detail: "co_host" });
    expect(all[3]).toMatchObject({ actor_id: friend, subject_id: friend });
    expect(all[5]).toMatchObject({ actor_id: host, subject_id: stranger });
  });

  it("does not log invitations, so members never learn who was invited", async () => {
    const roomId = await privateRoom();
    await befriend(host, friend);
    const id = await invite(host, roomId, friend);
    await respond(friend, id, true);
    // Only the three people who joined (the moderator, the member and the accepted friend): no "invited" entries.
    expect((await events(roomId)).map((event) => event.kind)).toEqual(["joined", "joined", "joined"]);
  });

  it("is visible to members only", async () => {
    const roomId = await privateRoom();
    await q(host, `update public.rooms set description = 'x' where id = $1`, [roomId]);
    expect((await q(member, `select * from public.room_events where room_id = $1`, [roomId])).rows.length).toBeGreaterThan(0);
    expect((await q(stranger, `select * from public.room_events where room_id = $1`, [roomId])).rows).toHaveLength(0);
    expect(await errorCode(() => q(host, `insert into public.room_events (room_id, kind) values ($1, 'closed')`, [roomId]))).toBe("42501");
    expect(await errorCode(() => q(host, `delete from public.room_events where room_id = $1`, [roomId]))).toBe("42501");
  });

  it("is listed with names, newest first, to members only", async () => {
    const roomId = await privateRoom();
    await q(host, `select public.set_member_role($1, $2, 'co_host')`, [roomId, member]);
    const list = (userId: string, limit = 30) =>
      q<{ kind: string; actor_display_name: string | null; subject_display_name: string | null }>(userId, `select * from public.list_room_events($1, $2)`, [roomId, limit]);
    const rows = (await list(member)).rows;
    expect(rows[0]).toMatchObject({ kind: "role_changed", actor_display_name: "Host Person", subject_display_name: "Member Person" });
    expect(rows.map((row) => row.kind)).toEqual(["role_changed", "joined", "joined"]);
    expect((await list(member, 1)).rows).toHaveLength(1);
    expect((await list(stranger)).rows).toEqual([]);
    expect(await errorCode(() => asAnon(() => db.query(`select * from public.list_room_events($1)`, [roomId])))).toBe("42501");
    // A deleted account keeps its entries, without a name.
    await db.query(`delete from auth.users where id = $1`, [mod]);
    expect((await list(host)).rows.find((row) => row.kind === "left")).toMatchObject({ actor_display_name: null });
  });

  it("keeps only the newest 200", async () => {
    const roomId = await privateRoom();
    await db.query(`select public.log_room_event($1, 'settings_updated', null, null) from generate_series(1, 230)`, [roomId]);
    const count = await db.query<{ n: number }>(`select count(*)::int as n from public.room_events where room_id = $1`, [roomId]);
    expect(count.rows[0]?.n).toBe(200);
  });

  it("does not stop a room, or an account, from being deleted", async () => {
    const roomId = await privateRoom();
    await q(host, `update public.rooms set description = 'x' where id = $1`, [roomId]);
    await expect(q(host, `delete from public.rooms where id = $1`, [roomId])).resolves.toBeDefined();

    const second = await createRoom(host, { isPrivate: true });
    await seat(second, member);
    await expect(db.query(`delete from auth.users where id = $1`, [member])).resolves.toBeDefined();
    expect((await events(second)).map((event) => event.kind)).toEqual(["joined", "left"]);
  });
});

describe("live updates", () => {
  const sent = async (topic: string) =>
    (await db.query<{ table_name: string; event: string }>(`select table_name, event from realtime.sent where topic = $1 order by id`, [topic])).rows.map((row) => `${row.table_name}:${row.event}`);

  it("announces role changes, settings, closure and the activity list on the room's channel", async () => {
    const roomId = await privateRoom();
    await q(host, `select public.set_member_role($1, $2, 'co_host')`, [roomId, member]);
    await q(host, `update public.rooms set description = 'live' where id = $1`, [roomId]);
    await q(host, `select public.close_room($1)`, [roomId]);
    const messages = await sent(`room:${roomId}`);
    expect(messages).toContain("room_members:UPDATE");
    expect(messages).toContain("rooms:UPDATE");
    expect(messages).toContain("room_events:INSERT");
    expect(messages.filter((message) => message === "rooms:UPDATE").length).toBeGreaterThanOrEqual(2);
  });

  it("sends invitation changes to the two people, never to the room", async () => {
    const roomId = await privateRoom();
    await befriend(host, friend);
    await db.exec(`delete from realtime.sent`);
    const id = await invite(host, roomId, friend);
    await respond(friend, id, true);
    expect(await sent(`user:${friend}`)).toEqual(expect.arrayContaining(["room_invitations:INSERT", "room_invitations:UPDATE"]));
    expect(await sent(`user:${host}`)).toEqual(expect.arrayContaining(["room_invitations:INSERT", "room_invitations:UPDATE"]));
    expect(await sent(`user:${stranger}`)).toEqual([]);
    expect((await sent(`room:${roomId}`)).filter((message) => message.startsWith("room_invitations"))).toEqual([]);
  });

  async function receivable(userId: string, topic: string, extension: string) {
    await db.query(`insert into realtime.messages (topic, extension) values ($1, $2)`, [topic, extension]);
    return asUser(userId, async () => {
      await db.exec(`select set_config('realtime.topic', '${topic}', false);`);
      try {
        return (await db.query(`select 1 from realtime.messages where topic = '${topic}' and extension = '${extension}'`)).rows.length > 0;
      } finally {
        await db.exec(`select set_config('realtime.topic', '', false);`);
      }
    });
  }

  async function canSend(userId: string, topic: string, extension: string) {
    return asUser(userId, async () => {
      await db.exec(`select set_config('realtime.topic', '${topic}', false);`);
      try {
        await db.query(`insert into realtime.messages (topic, extension) values ($1, $2)`, [topic, extension]);
        return true;
      } catch (error) {
        if ((error as { code?: string }).code === "42501") return false;
        throw error;
      } finally {
        await db.exec(`select set_config('realtime.topic', '', false);`);
      }
    });
  }

  it("lets room members, and only them, receive presence", async () => {
    const roomId = await privateRoom();
    const topic = `room:${roomId}`;
    expect(await receivable(host, topic, "presence")).toBe(true);
    expect(await receivable(member, topic, "presence")).toBe(true);
    expect(await receivable(stranger, topic, "presence")).toBe(false);
    expect(await receivable(host, `room:${crypto.randomUUID()}`, "presence")).toBe(false);
  });

  it("lets room members, and only them, send presence, and nobody send ordinary messages", async () => {
    const roomId = await privateRoom();
    const topic = `room:${roomId}`;
    expect(await canSend(member, topic, "presence")).toBe(true);
    expect(await canSend(stranger, topic, "presence")).toBe(false);
    expect(await canSend(host, topic, "broadcast")).toBe(false);
    expect(await canSend(member, `room:${crypto.randomUUID()}`, "presence")).toBe(false);
  });

  it("stops a removed member from sending or receiving presence", async () => {
    const roomId = await privateRoom();
    await q(host, `delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, member]);
    expect(await receivable(member, `room:${roomId}`, "presence")).toBe(false);
    expect(await canSend(member, `room:${roomId}`, "presence")).toBe(false);
  });
});

describe("room cover pictures", () => {
  const put = (userId: string, path: string) =>
    q(userId, `insert into storage.objects (bucket_id, name) values ('room-covers', $1) returning id`, [path]);

  it("creates a public bucket with size and type limits", async () => {
    const bucket = await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'room-covers'`);
    expect(bucket.rows[0]).toMatchObject({ public: true });
    expect(Number(bucket.rows[0]?.file_size_limit)).toBe(2097152);
    expect(bucket.rows[0]?.allowed_mime_types).toEqual(["image/jpeg", "image/png", "image/webp"]);
  });

  it("lets only the room's host add, replace and remove files in the room's folder", async () => {
    const roomId = await privateRoom();
    const path = `${roomId}/${crypto.randomUUID()}.png`;
    expect((await put(host, path)).rows).toHaveLength(1);
    expect(await errorCode(() => put(mod, `${roomId}/${crypto.randomUUID()}.png`))).toBe("42501");
    expect(await errorCode(() => put(member, `${roomId}/${crypto.randomUUID()}.png`))).toBe("42501");
    expect(await errorCode(() => put(stranger, `${roomId}/${crypto.randomUUID()}.png`))).toBe("42501");
    expect((await q(mod, `delete from storage.objects where bucket_id = 'room-covers' and name = $1 returning id`, [path])).rows).toHaveLength(0);
    expect((await q(host, `delete from storage.objects where bucket_id = 'room-covers' and name = $1 returning id`, [path])).rows).toHaveLength(1);
  });

  it("keeps a host out of other rooms' folders and refuses folders that are not room ids", async () => {
    const mine = await createRoom(host);
    const theirs = await createRoom(stranger);
    expect(await errorCode(() => put(host, `${theirs}/${crypto.randomUUID()}.png`))).toBe("42501");
    expect(await errorCode(() => put(host, `not-a-room/${crypto.randomUUID()}.png`))).toBe("42501");
    expect(await errorCode(() => put(host, `${crypto.randomUUID()}/${crypto.randomUUID()}.png`))).toBe("42501");
    expect((await put(host, `${mine}/${crypto.randomUUID()}.png`)).rows).toHaveLength(1);
  });

  it("follows the room when the host changes", async () => {
    const roomId = await privateRoom();
    await q(host, `select public.transfer_room_ownership($1, $2)`, [roomId, member]);
    expect((await put(member, `${roomId}/${crypto.randomUUID()}.webp`)).rows).toHaveLength(1);
    expect(await errorCode(() => put(host, `${roomId}/${crypto.randomUUID()}.webp`))).toBe("42501");
  });
});
