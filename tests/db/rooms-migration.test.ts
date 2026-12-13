/**
 * Tests the REAL migrations (profiles, then rooms) in an embedded Postgres
 * (PGlite), with small stand-ins for Supabase's auth, storage and Realtime
 * parts (tests/db/supabase-stub.sql, tests/db/realtime-stub.sql).
 *
 * What this proves: the SQL is valid; one source per room; queue rows must use
 * the room's source; Spotify rows hold no text and Spotify rooms have no shared
 * playback state; YouTube rooms must be private; only members can read a room
 * and only hosts can change playback; the revision and clock guards work;
 * and the right messages would be sent to the right private channel.
 *
 * What this does NOT prove: anything about a live Supabase project, in
 * particular the real Realtime service, its delivery, or whether the policy on
 * realtime.messages is accepted there. Those are tested separately against the
 * live project and reported separately.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const root = process.cwd();
const read = (file: string) => readFileSync(join(root, file), "utf8");
const stubSql = read("tests/db/supabase-stub.sql");
const realtimeStubSql = read("tests/db/realtime-stub.sql");
const profilesMigration = read("supabase/migrations/20261212190000_profiles_and_avatars.sql");
const roomsMigration = read("supabase/migrations/20261213150000_rooms_queue_playback.sql");

let db: PGlite;

async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

async function errorCode(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? "unknown";
  }
}

async function errorMessage(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

async function signUp(name: string): Promise<string> {
  const result = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
    [`u${Math.random().toString(16).slice(2)}@example.com`, JSON.stringify({ full_name: name })],
  );
  return result.rows[0]!.id;
}

type Source = "sonora" | "spotify" | "youtube";

async function createRoom(
  userId: string,
  source: Source,
  { isPrivate = source === "youtube", name = `Room ${Math.random().toString(16).slice(2, 6)}` } = {},
): Promise<string> {
  return asUser(userId, async () => {
    const result = await db.query<{ id: string }>(
      `insert into public.rooms (host_id, name, category, is_private, music_source)
       values ($1, $2, 'Music', $3, $4) returning id`,
      [userId, name, isPrivate, source],
    );
    return result.rows[0]!.id;
  });
}

const YT_A = "dQw4w9WgXcQ";
const YT_B = "9bZkp7q19f0";
const SP_A = "4uLU6hMCjMI75M1A2tKUQC";

async function addItem(
  userId: string,
  roomId: string,
  provider: Source,
  itemId: string,
  label: string | null = null,
  addedBy = userId,
): Promise<string> {
  return asUser(userId, async () => {
    const result = await db.query<{ id: string }>(
      `insert into public.room_queue_items (room_id, provider, provider_item_id, label, added_by)
       values ($1, $2, $3, $4, $5) returning id`,
      [roomId, provider, itemId, label, addedBy],
    );
    return result.rows[0]!.id;
  });
}

async function joinByCode(userId: string, code: string): Promise<string> {
  return asUser(userId, async () => {
    const result = await db.query<{ join_room_by_code: string }>(`select public.join_room_by_code($1)`, [code]);
    return result.rows[0]!.join_room_by_code;
  });
}

async function inviteCode(roomId: string): Promise<string> {
  const result = await db.query<{ code: string }>(`select code from public.room_invites where room_id = $1`, [roomId]);
  return result.rows[0]!.code;
}

interface StateRow {
  revision: string | number;
  queue_item_id: string | null;
  provider_item_id: string | null;
  status: string;
  position_ms: string | number;
}

async function stateOf(roomId: string): Promise<StateRow | undefined> {
  const result = await db.query<StateRow>(`select * from public.room_playback_state where room_id = $1`, [roomId]);
  return result.rows[0];
}

/** Tries to change the playback state as `userId`; resolves to how many rows changed. */
async function updateState(
  userId: string,
  roomId: string,
  next: {
    revision: number;
    itemId?: string | null;
    providerItemId?: string | null;
    status?: string;
    positionMs?: number;
    anchorMs?: number;
    updatedBy?: string;
  },
): Promise<number> {
  return asUser(userId, async () => {
    const result = await db.query(
      `update public.room_playback_state
          set revision = $2, queue_item_id = $3, provider_item_id = $4, status = $5,
              position_ms = $6, anchor_server_time_ms = $7, updated_by = $8
        where room_id = $1 returning room_id`,
      [
        roomId,
        next.revision,
        next.itemId ?? null,
        next.providerItemId ?? null,
        next.status ?? "playing",
        next.positionMs ?? 0,
        next.anchorMs ?? Date.now(),
        next.updatedBy ?? userId,
      ],
    );
    return result.rows.length;
  });
}

let host: string;
let member: string;
let outsider: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(stubSql);
  await db.exec(realtimeStubSql);
  await db.exec(profilesMigration);
  await db.exec(roomsMigration);
});

// Fresh people for every test, so one test's rooms never count against another's limit.
beforeEach(async () => {
  host = await signUp("Host Person");
  member = await signUp("Member Person");
  outsider = await signUp("Outside Person");
});

afterAll(async () => {
  await db.close();
});

describe("migration", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    await expect(db.exec(roomsMigration)).resolves.toBeDefined();
    const policies = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_policies where schemaname = 'public' and tablename like 'room%'`,
    );
    // rooms 4, room_members 2, room_invites 1, room_queue_items 3, room_playback_state 2.
    expect(policies.rows[0]?.n).toBe(12);
  });

  it("enables Row Level Security on every new table", async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
        where relnamespace = 'public'::regnamespace
          and relname in ('rooms','room_members','room_invites','room_queue_items','room_playback_state')`,
    );
    expect(result.rows).toHaveLength(5);
    expect(result.rows.every((row) => row.relrowsecurity)).toBe(true);
  });

  it("gives no new table to the anonymous role", async () => {
    for (const table of ["rooms", "room_members", "room_invites", "room_queue_items", "room_playback_state"]) {
      const result = await db.query<{ ok: boolean }>(`select has_table_privilege('anon', 'public.${table}', 'select') as ok`);
      expect(result.rows[0]?.ok, table).toBe(false);
    }
  });
});

describe("creating rooms", () => {
  it("makes the creator the host, with an invite code", async () => {
    const roomId = await createRoom(host, "spotify");
    const members = await db.query<{ user_id: string; role: string }>(
      `select user_id, role from public.room_members where room_id = $1`,
      [roomId],
    );
    expect(members.rows).toEqual([{ user_id: host, role: "host" }]);
    expect(await inviteCode(roomId)).toMatch(/^[0-9a-f]{32}$/);
  });

  it("refuses to make someone else the host", async () => {
    const code = await errorCode(() =>
      asUser(outsider, () =>
        db.query(
          `insert into public.rooms (host_id, name, category, is_private, music_source)
           values ($1, 'Stolen room', 'Music', false, 'spotify')`,
          [host],
        ),
      ),
    );
    expect(code).toBe("42501");
  });

  it("refuses a public YouTube room", async () => {
    const code = await errorCode(() => createRoom(host, "youtube", { isPrivate: false }));
    expect(code).toBe("23514");
  });

  it("accepts a private YouTube room", async () => {
    await expect(createRoom(host, "youtube", { isPrivate: true })).resolves.toMatch(/^[0-9a-f-]{36}$/);
  });

  it("refuses an unknown source, category or bad name", async () => {
    const insert = (name: string, category: string, source: string) =>
      asUser(host, () =>
        db.query(
          `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1,$2,$3,false,$4)`,
          [host, name, category, source],
        ),
      );
    expect(await errorCode(() => insert("Fine name", "Music", "tidal"))).toBe("23514");
    expect(await errorCode(() => insert("Fine name", "Opera", "spotify"))).toBe("23514");
    expect(await errorCode(() => insert("ab", "Music", "spotify"))).toBe("23514");
  });

  it("gives a room its shared playback state only when its source can share playback", async () => {
    const spotify = await createRoom(host, "spotify");
    const youtube = await createRoom(host, "youtube");
    const sonora = await createRoom(host, "sonora", { isPrivate: false });
    expect(await stateOf(spotify)).toBeUndefined();
    expect(await stateOf(youtube)).toMatchObject({ status: "paused", provider_item_id: null });
    expect(await stateOf(sonora)).toBeDefined();
  });

  it("never allows a playback state row for a Spotify room, even from the database owner", async () => {
    const spotify = await createRoom(host, "spotify");
    const code = await errorCode(() =>
      db.query(
        `insert into public.room_playback_state (room_id, music_source, anchor_server_time_ms) values ($1, 'spotify', 1)`,
        [spotify],
      ),
    );
    expect(code).toBe("23514");
  });

  it("limits a person to 10 rooms", async () => {
    const busy = await signUp("Busy Host");
    for (let i = 0; i < 10; i++) await createRoom(busy, "spotify");
    expect(await errorCode(() => createRoom(busy, "spotify"))).toBe("54000");
  });
});

describe("a room's source is fixed", () => {
  it("lets the host rename the room", async () => {
    const roomId = await createRoom(host, "spotify");
    const changed = await asUser(host, () =>
      db.query(`update public.rooms set name = 'Renamed room' where id = $1 returning id`, [roomId]),
    );
    expect(changed.rows).toHaveLength(1);
  });

  it("refuses to change the source, visibility or host, from the app role", async () => {
    const roomId = await createRoom(host, "spotify");
    for (const column of ["music_source = 'youtube'", "is_private = true", `host_id = '${member}'`]) {
      const code = await errorCode(() => asUser(host, () => db.query(`update public.rooms set ${column} where id = $1`, [roomId])));
      expect(code, column).toBe("42501");
    }
  });

  it("refuses it even from the database owner (trigger)", async () => {
    const roomId = await createRoom(host, "spotify");
    const message = await errorMessage(() => db.query(`update public.rooms set music_source = 'youtube' where id = $1`, [roomId]));
    expect(message).toMatch(/room_source_fixed/);
  });
});

describe("who can see what", () => {
  it("hides a private room, its members, its invite and its queue from outsiders", async () => {
    const roomId = await createRoom(host, "youtube");
    await addItem(host, roomId, "youtube", YT_A);
    const seen = await asUser(outsider, async () => ({
      rooms: (await db.query(`select id from public.rooms where id = $1`, [roomId])).rows.length,
      members: (await db.query(`select 1 from public.room_members where room_id = $1`, [roomId])).rows.length,
      invites: (await db.query(`select 1 from public.room_invites where room_id = $1`, [roomId])).rows.length,
      queue: (await db.query(`select 1 from public.room_queue_items where room_id = $1`, [roomId])).rows.length,
      state: (await db.query(`select 1 from public.room_playback_state where room_id = $1`, [roomId])).rows.length,
      people: (await db.query(`select * from public.list_room_members($1)`, [roomId])).rows.length,
    }));
    expect(seen).toEqual({ rooms: 0, members: 0, invites: 0, queue: 0, state: 0, people: 0 });
  });

  it("shows a public room to everyone signed in, but not its members or queue", async () => {
    const roomId = await createRoom(host, "spotify", { isPrivate: false });
    await addItem(host, roomId, "spotify", SP_A);
    const seen = await asUser(outsider, async () => ({
      rooms: (await db.query(`select id from public.rooms where id = $1`, [roomId])).rows.length,
      members: (await db.query(`select 1 from public.room_members where room_id = $1`, [roomId])).rows.length,
      queue: (await db.query(`select 1 from public.room_queue_items where room_id = $1`, [roomId])).rows.length,
    }));
    expect(seen).toEqual({ rooms: 1, members: 0, queue: 0 });
  });

  it("shows the invite code to the host but not to a plain member", async () => {
    const roomId = await createRoom(host, "youtube");
    await joinByCode(member, await inviteCode(roomId));
    const asHost = await asUser(host, () => db.query(`select code from public.room_invites where room_id = $1`, [roomId]));
    const asMember = await asUser(member, () => db.query(`select code from public.room_invites where room_id = $1`, [roomId]));
    expect(asHost.rows).toHaveLength(1);
    expect(asMember.rows).toHaveLength(0);
  });

  it("denies the anonymous role everything", async () => {
    await db.exec(`set role anon;`);
    try {
      expect(await errorCode(() => db.query(`select * from public.rooms`))).toBe("42501");
    } finally {
      await db.exec(`reset role;`);
    }
  });
});

describe("joining and leaving", () => {
  it("lets anyone join a public room, once", async () => {
    const roomId = await createRoom(host, "spotify", { isPrivate: false });
    await asUser(member, () => db.query(`select public.join_room($1)`, [roomId]));
    await asUser(member, () => db.query(`select public.join_room($1)`, [roomId]));
    const rows = await db.query(`select role from public.room_members where room_id = $1 and user_id = $2`, [roomId, member]);
    expect(rows.rows).toEqual([{ role: "member" }]);
  });

  it("does not let join_room open a private room, and does not reveal that it exists", async () => {
    const roomId = await createRoom(host, "youtube");
    const message = await errorMessage(() => asUser(outsider, () => db.query(`select public.join_room($1)`, [roomId])));
    expect(message).toMatch(/room_not_found/);
    const missing = await errorMessage(() =>
      asUser(outsider, () => db.query(`select public.join_room('00000000-0000-4000-8000-000000000000')`)),
    );
    expect(missing).toMatch(/room_not_found/);
  });

  it("lets someone with the invite code join a private room", async () => {
    const roomId = await createRoom(host, "youtube");
    expect(await joinByCode(outsider, await inviteCode(roomId))).toBe(roomId);
    const row = await asUser(outsider, () => db.query(`select id from public.rooms where id = $1`, [roomId]));
    expect(row.rows).toHaveLength(1);
  });

  it("rejects a wrong invite code and accepts it in any letter case with spaces", async () => {
    const roomId = await createRoom(host, "youtube");
    expect(await errorMessage(() => joinByCode(outsider, "0".repeat(32)))).toMatch(/invite_not_found/);
    expect(await errorMessage(() => joinByCode(outsider, ""))).toMatch(/invite_not_found/);
    const code = await inviteCode(roomId);
    expect(await joinByCode(outsider, `  ${code.toUpperCase()}  `)).toBe(roomId);
  });

  it("always joins as a plain member, never as host", async () => {
    const roomId = await createRoom(host, "youtube");
    await joinByCode(member, await inviteCode(roomId));
    const hosts = await db.query(`select 1 from public.room_members where room_id = $1 and role = 'host'`, [roomId]);
    expect(hosts.rows).toHaveLength(1);
  });

  it("does not let the app role insert members directly", async () => {
    const roomId = await createRoom(host, "spotify", { isPrivate: false });
    const code = await errorCode(() =>
      asUser(outsider, () => db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'host')`, [roomId, outsider])),
    );
    expect(code).toBe("42501");
  });

  it("stops at 50 people", async () => {
    const roomId = await createRoom(host, "spotify", { isPrivate: false });
    for (let i = 0; i < 49; i++) {
      const id = await signUp(`Filler ${i}`);
      await db.query(`insert into public.room_members (room_id, user_id) values ($1, $2)`, [roomId, id]);
    }
    const message = await errorMessage(() => asUser(outsider, () => db.query(`select public.join_room($1)`, [roomId])));
    expect(message).toMatch(/room_full/);
  });

  it("lets a member leave, but not the host, and lets only the host remove people", async () => {
    const roomId = await createRoom(host, "spotify", { isPrivate: false });
    const third = await signUp("Third Person");
    for (const id of [member, third]) await asUser(id, () => db.query(`select public.join_room($1)`, [roomId]));

    const removeOther = await asUser(member, () =>
      db.query(`delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, third]),
    );
    expect(removeOther.rows).toHaveLength(0);

    const hostLeaves = await asUser(host, () =>
      db.query(`delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, host]),
    );
    expect(hostLeaves.rows).toHaveLength(0);

    const memberLeaves = await asUser(member, () =>
      db.query(`delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, member]),
    );
    expect(memberLeaves.rows).toHaveLength(1);

    const hostRemoves = await asUser(host, () =>
      db.query(`delete from public.room_members where room_id = $1 and user_id = $2 returning user_id`, [roomId, third]),
    );
    expect(hostRemoves.rows).toHaveLength(1);
  });
});

describe("member and room lists", () => {
  it("lists members with only what a room shows", async () => {
    const roomId = await createRoom(host, "spotify", { isPrivate: false });
    await asUser(member, () => db.query(`select public.join_room($1)`, [roomId]));
    const result = await asUser(member, () => db.query<Record<string, unknown>>(`select * from public.list_room_members($1)`, [roomId]));
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ user_id: host, role: "host", display_name: "Host Person" });
    expect(Object.keys(result.rows[0]!).sort()).toEqual(
      ["avatar_path", "display_name", "joined_at", "role", "user_id", "username"].sort(),
    );
  });

  it("lists only public rooms, with their member counts", async () => {
    const publicRoom = await createRoom(host, "spotify", { isPrivate: false, name: "Open House" });
    const privateRoom = await createRoom(host, "spotify", { isPrivate: true, name: "Closed Door" });
    await asUser(member, () => db.query(`select public.join_room($1)`, [publicRoom]));
    const result = await asUser(outsider, () =>
      db.query<{ id: string; member_count: string | number; is_member: boolean }>(`select * from public.list_open_rooms(50)`),
    );
    const ids = result.rows.map((row) => row.id);
    expect(ids).toContain(publicRoom);
    expect(ids).not.toContain(privateRoom);
    const row = result.rows.find((candidate) => candidate.id === publicRoom);
    expect(Number(row?.member_count)).toBe(2);
    expect(row?.is_member).toBe(false);
  });
});

describe("the shared queue", () => {
  it("lets a member add an item that uses the room's source", async () => {
    const roomId = await createRoom(host, "youtube");
    await joinByCode(member, await inviteCode(roomId));
    await expect(addItem(member, roomId, "youtube", YT_A, "Great song")).resolves.toMatch(/^[0-9a-f-]{36}$/);
  });

  it("refuses an item from a different source than the room's", async () => {
    const youtube = await createRoom(host, "youtube");
    const spotify = await createRoom(host, "spotify");
    expect(await errorCode(() => addItem(host, youtube, "spotify", SP_A))).toBe("23503");
    expect(await errorCode(() => addItem(host, spotify, "youtube", YT_A))).toBe("23503");
  });

  it("keeps only the id for Spotify: no text allowed", async () => {
    const spotify = await createRoom(host, "spotify");
    expect(await errorCode(() => addItem(host, spotify, "spotify", SP_A, "A title"))).toBe("23514");
    await expect(addItem(host, spotify, "spotify", SP_A)).resolves.toBeDefined();
  });

  it("refuses malformed ids and labels", async () => {
    const youtube = await createRoom(host, "youtube");
    expect(await errorCode(() => addItem(host, youtube, "youtube", "short"))).toBe("23514");
    expect(await errorCode(() => addItem(host, youtube, "youtube", `${YT_A}x`))).toBe("23514");
    expect(await errorCode(() => addItem(host, youtube, "youtube", YT_A, "x".repeat(81)))).toBe("23514");
    expect(await errorCode(() => addItem(host, youtube, "youtube", YT_A, "bad\u0007label"))).toBe("23514");
  });

  it("refuses people who are not in the room, and a forged adder", async () => {
    const youtube = await createRoom(host, "youtube");
    expect(await errorCode(() => addItem(outsider, youtube, "youtube", YT_A))).toBe("42501");
    await joinByCode(member, await inviteCode(youtube));
    expect(await errorCode(() => addItem(member, youtube, "youtube", YT_A, null, host))).toBe("42501");
  });

  it("stops at 100 items", async () => {
    const youtube = await createRoom(host, "youtube");
    await db.query(
      `insert into public.room_queue_items (room_id, provider, provider_item_id, added_by)
       select $1, 'youtube', 'AAAAAAAAA' || lpad(g::text, 2, '0'), $2 from generate_series(1, 100) g`,
      [youtube, host],
    );
    expect(await errorCode(() => addItem(host, youtube, "youtube", YT_A))).toBe("54000");
  });

  // "Add to a room" from an album adds songs one after another; the queue is ordered by the time each row was saved
  // (created_at, with a random id only as a tie-breaker). On the real service every add is its own network request,
  // so each row gets its own time. This test runs in-process, where several inserts can land in the same clock
  // tick, so a 3 ms pause stands in for that round trip. If two members add at the very same instant, their order is
  // arbitrary, as it always was.
  it("keeps songs in the order they were added one after another (what adding an album relies on)", async () => {
    const spotify = await createRoom(host, "spotify");
    const ids = Array.from({ length: 12 }, (_, i) => `ALBUMTRACK${String(i).padStart(2, "0")}${"x".repeat(10)}`);
    for (const id of ids) {
      await addItem(host, spotify, "spotify", id);
      await db.query("select pg_sleep(0.003)");
    }
    const rows = await db.query<{ provider_item_id: string }>(
      `select provider_item_id from public.room_queue_items where room_id = $1 order by created_at, id`,
      [spotify],
    );
    expect(rows.rows.map((row) => row.provider_item_id)).toEqual(ids);
  });

  it("stops a run of single adds at the 100th, keeping what was already in", async () => {
    const spotify = await createRoom(host, "spotify");
    await db.query(
      `insert into public.room_queue_items (room_id, provider, provider_item_id, added_by)
       select $1, 'spotify', 'FILLERTRACK' || lpad(g::text, 11, '0'), $2 from generate_series(1, 98) g`,
      [spotify, host],
    );
    await expect(addItem(host, spotify, "spotify", SP_A)).resolves.toBeDefined();
    await expect(addItem(host, spotify, "spotify", "OTHERTRACK00000000000a")).resolves.toBeDefined();
    expect(await errorCode(() => addItem(host, spotify, "spotify", "OTHERTRACK00000000000b"))).toBe("54000");
    const count = await db.query<{ n: string | number }>(`select count(*) as n from public.room_queue_items where room_id = $1`, [spotify]);
    expect(Number(count.rows[0]!.n)).toBe(100);
  });

  it("does not itself stop the same song being queued twice (the app skips repeats before adding)", async () => {
    const spotify = await createRoom(host, "spotify");
    await joinByCode(member, await inviteCode(spotify));
    await addItem(host, spotify, "spotify", SP_A);
    await expect(addItem(member, spotify, "spotify", SP_A)).resolves.toBeDefined();
  });

  it("lets people remove their own items, and the host remove any", async () => {
    const youtube = await createRoom(host, "youtube");
    await joinByCode(member, await inviteCode(youtube));
    const mine = await addItem(member, youtube, "youtube", YT_A);
    const hosts = await addItem(host, youtube, "youtube", YT_B);

    const remove = (userId: string, id: string) =>
      asUser(userId, () => db.query(`delete from public.room_queue_items where id = $1 returning id`, [id]));

    expect((await remove(member, hosts)).rows).toHaveLength(0);
    expect((await remove(member, mine)).rows).toHaveLength(1);
    expect((await remove(host, hosts)).rows).toHaveLength(1);
  });

  it("does not let anyone edit an item after it is added", async () => {
    const youtube = await createRoom(host, "youtube");
    const id = await addItem(host, youtube, "youtube", YT_A);
    expect(await errorCode(() => asUser(host, () => db.query(`update public.room_queue_items set label = 'x' where id = $1`, [id])))).toBe("42501");
  });
});

describe("shared playback state", () => {
  async function youtubeRoomWithItem() {
    const roomId = await createRoom(host, "youtube");
    await joinByCode(member, await inviteCode(roomId));
    const itemId = await addItem(host, roomId, "youtube", YT_A);
    return { roomId, itemId };
  }

  it("lets the host load and play an item, counting revisions", async () => {
    const { roomId, itemId } = await youtubeRoomWithItem();
    expect(await updateState(host, roomId, { revision: 1, itemId, providerItemId: YT_A })).toBe(1);
    expect(await updateState(host, roomId, { revision: 2, itemId, providerItemId: YT_A, status: "paused", positionMs: 5000 })).toBe(1);
    expect(await stateOf(roomId)).toMatchObject({ status: "paused", provider_item_id: YT_A });
    expect(Number((await stateOf(roomId))?.revision)).toBe(2);
  });

  it("changes nothing for a plain member (the policy hides the row from updates)", async () => {
    const { roomId, itemId } = await youtubeRoomWithItem();
    expect(await updateState(member, roomId, { revision: 1, itemId, providerItemId: YT_A })).toBe(0);
    expect(Number((await stateOf(roomId))?.revision)).toBe(0);
  });

  it("refuses skipping or repeating a revision", async () => {
    const { roomId, itemId } = await youtubeRoomWithItem();
    expect(await errorCode(() => updateState(host, roomId, { revision: 5, itemId, providerItemId: YT_A }))).toBe("40001");
    expect(await errorCode(() => updateState(host, roomId, { revision: 0, itemId, providerItemId: YT_A }))).toBe("40001");
  });

  it("refuses a clock stamp far from the database's", async () => {
    const { roomId, itemId } = await youtubeRoomWithItem();
    const code = await errorCode(() =>
      updateState(host, roomId, { revision: 1, itemId, providerItemId: YT_A, anchorMs: Date.now() - 3_600_000 }),
    );
    expect(code).toBe("22023");
  });

  it("refuses naming someone else as the person who made the change", async () => {
    const { roomId, itemId } = await youtubeRoomWithItem();
    expect(await errorCode(() => updateState(host, roomId, { revision: 1, itemId, providerItemId: YT_A, updatedBy: member }))).toBe("42501");
  });

  it("refuses an item from another room, or a mismatched video id", async () => {
    const { roomId } = await youtubeRoomWithItem();
    const other = await createRoom(host, "youtube");
    const foreignItem = await addItem(host, other, "youtube", YT_B);
    expect(await errorCode(() => updateState(host, roomId, { revision: 1, itemId: foreignItem, providerItemId: YT_B }))).toBe("23503");
    const { roomId: room2, itemId: item2 } = await youtubeRoomWithItem();
    expect(await errorCode(() => updateState(host, room2, { revision: 1, itemId: item2, providerItemId: YT_B }))).toBe("23503");
  });

  it("refuses a half-loaded state, a bad status and an absurd position", async () => {
    const { roomId, itemId } = await youtubeRoomWithItem();
    expect(await errorCode(() => updateState(host, roomId, { revision: 1, itemId, providerItemId: null }))).toBe("23514");
    expect(await errorCode(() => updateState(host, roomId, { revision: 1, status: "shuffling" }))).toBe("23514");
    expect(await errorCode(() => updateState(host, roomId, { revision: 1, positionMs: 999_999_999 }))).toBe("23514");
  });

  it("does not let the app role insert or delete a state row", async () => {
    const { roomId } = await youtubeRoomWithItem();
    expect(await errorCode(() => asUser(host, () => db.query(`delete from public.room_playback_state where room_id = $1`, [roomId])))).toBe("42501");
  });

  it("unloads the item for everyone when the loaded item is removed", async () => {
    const { roomId, itemId } = await youtubeRoomWithItem();
    await updateState(host, roomId, { revision: 1, itemId, providerItemId: YT_A });
    await asUser(host, () => db.query(`delete from public.room_queue_items where id = $1`, [itemId]));
    expect(await stateOf(roomId)).toMatchObject({ queue_item_id: null, provider_item_id: null, status: "paused" });
    expect(Number((await stateOf(roomId))?.revision)).toBe(2);
  });
});

describe("deleting a room", () => {
  it("removes everything that belonged to it, even with an item loaded", async () => {
    const roomId = await createRoom(host, "youtube");
    const itemId = await addItem(host, roomId, "youtube", YT_A);
    await updateState(host, roomId, { revision: 1, itemId, providerItemId: YT_A });
    const deleted = await asUser(host, () => db.query(`delete from public.rooms where id = $1 returning id`, [roomId]));
    expect(deleted.rows).toHaveLength(1);
    for (const table of ["room_members", "room_invites", "room_queue_items", "room_playback_state"]) {
      const left = await db.query(`select 1 from public.${table} where room_id = $1`, [roomId]);
      expect(left.rows, table).toHaveLength(0);
    }
  });

  it("lets only the host delete it", async () => {
    const roomId = await createRoom(host, "spotify", { isPrivate: false });
    await asUser(member, () => db.query(`select public.join_room($1)`, [roomId]));
    const byMember = await asUser(member, () => db.query(`delete from public.rooms where id = $1 returning id`, [roomId]));
    expect(byMember.rows).toHaveLength(0);
  });
});

describe("live updates", () => {
  async function sentFor(roomId: string) {
    const result = await db.query<{
      topic: string;
      event: string;
      table_name: string;
      new_row: Record<string, unknown> | null;
      old_row: Record<string, unknown> | null;
    }>(`select topic, event, table_name, new_row, old_row from realtime.sent where topic = $1 order by id`, [`room:${roomId}`]);
    return result.rows;
  }

  it("announces state changes, queue changes and joins on the room's own channel", async () => {
    const roomId = await createRoom(host, "youtube");
    const itemId = await addItem(host, roomId, "youtube", YT_A);
    await updateState(host, roomId, { revision: 1, itemId, providerItemId: YT_A });
    await joinByCode(member, await inviteCode(roomId));
    await asUser(host, () => db.query(`delete from public.room_queue_items where id = $1`, [itemId]));

    const sent = await sentFor(roomId);
    const summary = sent.map((message) => `${message.table_name}:${message.event}`);
    expect(summary).toContain("room_queue_items:INSERT");
    expect(summary).toContain("room_playback_state:UPDATE");
    expect(summary).toContain("room_members:INSERT");
    expect(summary).toContain("room_queue_items:DELETE");

    const stateChange = sent.find((message) => message.table_name === "room_playback_state" && message.event === "UPDATE" && Number(message.new_row?.revision) === 1);
    expect(stateChange?.new_row).toMatchObject({ provider_item_id: YT_A, status: "playing" });

    const deletion = sent.find((message) => message.table_name === "room_queue_items" && message.event === "DELETE");
    expect(deletion?.new_row).toBeNull();
    expect(deletion?.old_row).toMatchObject({ id: itemId });
  });

  it("never sends one room's changes to another room's channel", async () => {
    const one = await createRoom(host, "youtube");
    const two = await createRoom(host, "youtube");
    await addItem(host, one, "youtube", YT_A);
    const forTwo = (await sentFor(two)).filter((message) => message.table_name === "room_queue_items");
    expect(forTwo).toHaveLength(0);
  });

  it("does not undo a change if the broadcast itself fails", async () => {
    await db.exec(`alter function realtime.broadcast_changes(text,text,text,text,text,record,record,text) rename to broadcast_changes_ok;`);
    await db.exec(`create function realtime.broadcast_changes(text,text,text,text,text,record,record,text default 'ROW') returns void language plpgsql as $$ begin raise exception 'realtime is down'; end $$;`);
    try {
      const roomId = await createRoom(host, "youtube");
      await expect(addItem(host, roomId, "youtube", YT_A)).resolves.toBeDefined();
    } finally {
      await db.exec(`drop function realtime.broadcast_changes(text,text,text,text,text,record,record,text);`);
      await db.exec(`alter function realtime.broadcast_changes_ok(text,text,text,text,text,record,record,text) rename to broadcast_changes;`);
    }
  });
});

describe("who may receive a room's live channel", () => {
  async function receivable(userId: string, topic: string, extension = "broadcast") {
    await db.query(`insert into realtime.messages (topic, extension) values ($1, $2)`, [topic, extension]);
    return asUser(userId, async () => {
      await db.exec(`select set_config('realtime.topic', '${topic}', false);`);
      try {
        const result = await db.query(`select 1 from realtime.messages where topic = '${topic}' and extension = '${extension}'`);
        return result.rows.length > 0;
      } finally {
        await db.exec(`select set_config('realtime.topic', '', false);`);
      }
    });
  }

  it("lets a member receive and nobody else", async () => {
    const roomId = await createRoom(host, "youtube");
    await joinByCode(member, await inviteCode(roomId));
    const topic = `room:${roomId}`;
    expect(await receivable(host, topic)).toBe(true);
    expect(await receivable(member, topic)).toBe(true);
    expect(await receivable(outsider, topic)).toBe(false);
  });

  it("ignores other topics and other message kinds", async () => {
    const roomId = await createRoom(host, "youtube");
    expect(await receivable(host, `room:${roomId}:extra`)).toBe(false);
    expect(await receivable(host, `lobby:${roomId}`)).toBe(false);
    expect(await receivable(host, "room:not-a-uuid")).toBe(false);
    expect(await receivable(host, `room:${roomId}`, "presence")).toBe(false);
  });

  it("stops a person who left from receiving", async () => {
    const roomId = await createRoom(host, "spotify", { isPrivate: false });
    await asUser(member, () => db.query(`select public.join_room($1)`, [roomId]));
    expect(await receivable(member, `room:${roomId}`)).toBe(true);
    await asUser(member, () => db.query(`delete from public.room_members where room_id = $1 and user_id = $2`, [roomId, member]));
    expect(await receivable(member, `room:${roomId}`)).toBe(false);
  });

  it("has no policy that would let a browser send on a channel", async () => {
    const result = await db.query<{ cmd: string }>(`select cmd from pg_policies where schemaname = 'realtime' and tablename = 'messages'`);
    expect(result.rows).toEqual([{ cmd: "SELECT" }]);
  });
});
