/**
 * Tests the REAL migrations (profiles, rooms, friends, rooms-and-invitations and
 * migration 8, the listening engine) in an embedded Postgres. Proves: the queue
 * order (existing songs keep their order, new songs go last, nobody can write the
 * order from a browser); reordering and shuffling (who may, closed rooms, one
 * change at a time per room, no song lost or doubled, the played songs stay put);
 * repeat is part of the revision-checked playback state; "started a song" reaches
 * the activity list for members only; one short live message per change.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, errorCode, errorMessage, signUp } = harness(() => db);

let host: string;
let mod: string;
let member: string;
let outsider: string;

beforeAll(async () => {
  db = await createDb([MIGRATIONS.profiles, MIGRATIONS.rooms, MIGRATIONS.friends, MIGRATIONS.invitations, MIGRATIONS.listening]);
});
beforeEach(async () => {
  host = await signUp("Host Person");
  mod = await signUp("Moderator Person");
  member = await signUp("Member Person");
  outsider = await signUp("Outsider Person");
});
afterAll(async () => {
  await db.close();
});

const q = <T extends object>(userId: string, sql: string, params: unknown[] = []) =>
  asUser(userId, () => db.query<T>(sql, params));

/** A YouTube video id (11 characters) for the nth song. */
const yt = (n: number) => `vid${String(n).padStart(8, "0")}`;

async function createRoom(userId: string, source: "youtube" | "spotify" = "youtube"): Promise<string> {
  const result = await q<{ id: string }>(
    userId,
    `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`,
    [userId, `Room ${Math.random().toString(16).slice(2, 8)}`, source === "youtube", source],
  );
  return result.rows[0]!.id;
}

async function seat(roomId: string, userId: string, role: "member" | "co_host" = "member") {
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, $3)`, [roomId, userId, role]);
}

/** A room with a host, a moderator and a member, and `count` songs added one by one by the host. */
async function roomWithSongs(count: number, source: "youtube" | "spotify" = "youtube") {
  const roomId = await createRoom(host, source);
  await seat(roomId, mod, "co_host");
  await seat(roomId, member, "member");
  const ids: string[] = [];
  for (let n = 1; n <= count; n += 1) ids.push(await addSong(host, roomId, n, source));
  return { roomId, ids };
}

const SPOTIFY_ID = (n: number) => `4uLU6hMCjMI75M1A2t${String(n).padStart(4, "0")}`;

async function addSong(userId: string, roomId: string, n: number, source: "youtube" | "spotify" = "youtube"): Promise<string> {
  const result = await q<{ id: string }>(
    userId,
    `insert into public.room_queue_items (room_id, provider, provider_item_id, added_by) values ($1, $2, $3, $4) returning id`,
    [roomId, source, source === "youtube" ? yt(n) : SPOTIFY_ID(n), userId],
  );
  return result.rows[0]!.id;
}

/** The queue as the app reads it: by order key, then time added, then id. */
async function order(roomId: string): Promise<string[]> {
  const result = await db.query<{ id: string }>(
    `select id from public.room_queue_items where room_id = $1 order by sort_key, created_at, id`,
    [roomId],
  );
  return result.rows.map((row) => row.id);
}

const move = (userId: string, roomId: string, itemId: string, afterId: string | null) =>
  q(userId, `select public.move_room_queue_item($1, $2, $3)`, [roomId, itemId, afterId]);
const shuffle = (userId: string, roomId: string) => q(userId, `select public.shuffle_room_queue($1)`, [roomId]);

async function sentMessages(roomId: string) {
  return (
    await db.query<{ event: string; table_name: string | null; new_row: Record<string, unknown> | null }>(
      `select event, table_name, new_row from realtime.sent where topic = $1 and operation = 'SEND' order by id`,
      [`room:${roomId}`],
    )
  ).rows;
}

interface StateRow {
  revision: string | number;
  queue_item_id: string | null;
  provider_item_id: string | null;
  status: string;
  repeat_mode: string;
}
const stateOf = async (roomId: string) =>
  (await db.query<StateRow>(`select * from public.room_playback_state where room_id = $1`, [roomId])).rows[0]!;

/** Loads a song into the room's shared state, as the host does (revision-checked, as the app does). */
async function loadSong(userId: string, roomId: string, itemId: string, providerItemId: string, revision: number) {
  return q(
    userId,
    `update public.room_playback_state
        set revision = $2, queue_item_id = $3, provider_item_id = $4, status = 'playing',
            position_ms = 0, anchor_server_time_ms = $5, updated_by = $6
      where room_id = $1 returning room_id`,
    [roomId, revision, itemId, providerItemId, Date.now(), userId],
  );
}

async function setRepeat(userId: string, roomId: string, revision: number, mode: string) {
  return q(
    userId,
    `update public.room_playback_state
        set revision = $2, repeat_mode = $3, anchor_server_time_ms = $4, updated_by = $5
      where room_id = $1 returning room_id`,
    [roomId, revision, mode, Date.now(), userId],
  );
}

const events = async (roomId: string) =>
  (await db.query<{ kind: string; actor_id: string | null; detail: string | null }>(
    `select kind, actor_id, detail from public.room_events where room_id = $1 order by id`,
    [roomId],
  )).rows;

describe("migration 8", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    await expect(db.exec(MIGRATIONS.listening)).resolves.toBeDefined();
  });

  it("does not change the order of a queue when it is run again", async () => {
    const { roomId } = await roomWithSongs(4);
    const before = await order(roomId);
    await db.exec(MIGRATIONS.listening);
    expect(await order(roomId)).toEqual(before);
  });

  it("gives the anonymous role no access to the new functions", async () => {
    for (const fn of ["move_room_queue_item(uuid, uuid, uuid)", "shuffle_room_queue(uuid)"]) {
      const anon = await db.query<{ ok: boolean }>(`select has_function_privilege('anon', 'public.${fn}', 'execute') as ok`);
      expect(anon.rows[0]?.ok, fn).toBe(false);
    }
    for (const fn of ["notify_queue_changed(uuid)", "apply_queue_order(uuid[])", "log_track_started()", "assign_queue_sort_key()"]) {
      const authenticated = await db.query<{ ok: boolean }>(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as ok`);
      expect(authenticated.rows[0]?.ok, fn).toBe(false);
    }
  });
});

describe("the order of the queue", () => {
  it("puts each new song after the last one, in the order they were added", async () => {
    const { roomId, ids } = await roomWithSongs(5);
    expect(await order(roomId)).toEqual(ids);
    // In the order the songs were added (their ids, in order), not "by time added": two songs added in the same instant tie on the time.
    const keys: number[] = [];
    for (const id of ids) keys.push(Number((await db.query<{ sort_key: string }>(`select sort_key from public.room_queue_items where id = $1`, [id])).rows[0]!.sort_key));
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps a stable order for songs saved in the same instant", async () => {
    const { roomId } = await roomWithSongs(1);
    await q(
      host,
      `insert into public.room_queue_items (room_id, provider, provider_item_id, added_by)
       values ($1, 'youtube', $2, $4), ($1, 'youtube', $3, $4)`,
      [roomId, yt(90), yt(91), host],
    );
    const first = await order(roomId);
    const second = await order(roomId);
    expect(first).toHaveLength(3);
    expect(second).toEqual(first);
    // both new songs come after the song that was already there
    expect(first[0]).toBe((await db.query<{ id: string }>(`select id from public.room_queue_items where room_id = $1 and provider_item_id = $2`, [roomId, yt(1)])).rows[0]!.id);
  });

  it("does not let anyone write the order from a browser", async () => {
    const { roomId, ids } = await roomWithSongs(2);
    // the insert grant lists its columns; sort_key is not one of them
    expect(
      await errorCode(() =>
        q(host, `insert into public.room_queue_items (room_id, provider, provider_item_id, added_by, sort_key) values ($1, 'youtube', $2, $3, -5)`, [roomId, yt(77), host]),
      ),
    ).toBe("42501");
    // there is no update grant on the table at all
    expect(await errorCode(() => q(host, `update public.room_queue_items set sort_key = 1 where id = $1`, [ids[0]!]))).toBe("42501");
    expect(await order(roomId)).toEqual(ids);
  });

  it("numbers songs that already exist in the order they had, when upgrading", async () => {
    const upgrade = await createDb([MIGRATIONS.profiles, MIGRATIONS.rooms, MIGRATIONS.friends, MIGRATIONS.invitations]);
    try {
      const old = harness(() => upgrade);
      const owner = await old.signUp("Old Owner");
      const roomId = (
        await old.asUser(owner, () =>
          upgrade.query<{ id: string }>(
            `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, 'Old Room', 'Music', true, 'youtube') returning id`,
            [owner],
          ),
        )
      ).rows[0]!.id;
      // Added "out of order" on purpose: the id order differs from the time order.
      const times = ["2026-12-13T10:00:03Z", "2026-12-13T10:00:01Z", "2026-12-13T10:00:02Z"];
      const added: string[] = [];
      for (const [index, time] of times.entries()) {
        const row = await upgrade.query<{ id: string }>(
          `insert into public.room_queue_items (room_id, provider, provider_item_id, added_by, created_at) values ($1, 'youtube', $2, $3, $4) returning id`,
          [roomId, yt(index + 1), owner, time],
        );
        added.push(row.rows[0]!.id);
      }
      const expected = [added[1]!, added[2]!, added[0]!]; // by time added
      await upgrade.exec(MIGRATIONS.listening);
      const after = await upgrade.query<{ id: string }>(`select id from public.room_queue_items where room_id = $1 order by sort_key, created_at, id`, [roomId]);
      expect(after.rows.map((row) => row.id)).toEqual(expected);
      const state = await upgrade.query<{ repeat_mode: string }>(`select repeat_mode from public.room_playback_state where room_id = $1`, [roomId]);
      expect(state.rows[0]?.repeat_mode).toBe("off");
    } finally {
      await upgrade.close();
    }
  });
});

describe("moving a song", () => {
  it("moves a song to the front, to the middle and to the end", async () => {
    const { roomId, ids } = await roomWithSongs(5);
    await move(host, roomId, ids[4]!, null);
    expect(await order(roomId)).toEqual([ids[4], ids[0], ids[1], ids[2], ids[3]]);
    await move(host, roomId, ids[4]!, ids[1]!);
    expect(await order(roomId)).toEqual([ids[0], ids[1], ids[4], ids[2], ids[3]]);
    await move(host, roomId, ids[0]!, ids[3]!);
    expect(await order(roomId)).toEqual([ids[1], ids[4], ids[2], ids[3], ids[0]]);
  });

  it("lets a moderator do it, and nobody else", async () => {
    const { roomId, ids } = await roomWithSongs(3);
    await move(mod, roomId, ids[2]!, null);
    expect(await order(roomId)).toEqual([ids[2], ids[0], ids[1]]);
    expect(await errorCode(() => move(member, roomId, ids[0]!, null))).toBe("42501");
    expect(await errorCode(() => move(outsider, roomId, ids[0]!, null))).toBe("42501");
    expect(await order(roomId)).toEqual([ids[2], ids[0], ids[1]]);
  });

  it("works in a Spotify room, where there is no shared playback", async () => {
    const { roomId, ids } = await roomWithSongs(3, "spotify");
    await move(host, roomId, ids[2]!, ids[0]!);
    expect(await order(roomId)).toEqual([ids[0], ids[2], ids[1]]);
  });

  it("refuses a song that is not in this room, and an unknown place", async () => {
    const one = await roomWithSongs(2);
    const two = await roomWithSongs(2);
    expect(await errorMessage(() => move(host, one.roomId, two.ids[0]!, null))).toContain("item_not_found");
    expect(await errorMessage(() => move(host, one.roomId, one.ids[0]!, two.ids[1]!))).toContain("item_not_found");
    expect(await errorMessage(() => move(host, one.roomId, crypto.randomUUID(), null))).toContain("item_not_found");
    expect(await order(one.roomId)).toEqual(one.ids);
  });

  it("does nothing when a song is moved after itself", async () => {
    const { roomId, ids } = await roomWithSongs(3);
    await db.exec(`delete from realtime.sent`);
    await move(host, roomId, ids[1]!, ids[1]!);
    expect(await order(roomId)).toEqual(ids);
    expect(await sentMessages(roomId)).toHaveLength(0);
  });

  it("is refused in a closed room, and the queue stays as it was", async () => {
    const { roomId, ids } = await roomWithSongs(3);
    await q(host, `select public.close_room($1)`, [roomId]);
    expect(await errorMessage(() => move(host, roomId, ids[2]!, null))).toContain("room_closed");
    expect(await errorMessage(() => shuffle(host, roomId))).toContain("room_closed");
    expect(await order(roomId)).toEqual(ids);
  });

  it("applies two people's moves one after the other, losing and doubling nothing", async () => {
    const { roomId, ids } = await roomWithSongs(6);
    // Both press at "the same time", each looking at the order [0..5]. The host moves
    // song 5 to the front; the moderator moves song 0 after song 3. The embedded test
    // database has ONE connection, so the two requests are sent one after the other
    // here; in a real database the per-room lock does the same ordering. What this
    // proves is the part that matters: each move is applied to the order the other
    // left behind, never to an old copy of it.
    await move(host, roomId, ids[5]!, null);
    await move(mod, roomId, ids[0]!, ids[3]!);
    const after = await order(roomId);
    expect(after).toHaveLength(6);
    expect(new Set(after).size).toBe(6);
    expect([...after].sort()).toEqual([...ids].sort());
    // Whichever ran second was applied to the order the first one left, so both moves took effect:
    expect(after[0]).toBe(ids[5]);
    expect(after.indexOf(ids[0]!)).toBe(after.indexOf(ids[3]!) + 1);
  });

  it("leaves the shared playback state alone", async () => {
    const { roomId, ids } = await roomWithSongs(3);
    await loadSong(host, roomId, ids[0]!, yt(1), 1);
    const before = await stateOf(roomId);
    await move(host, roomId, ids[0]!, ids[2]!);
    const after = await stateOf(roomId);
    expect(after.queue_item_id).toBe(ids[0]);
    expect(Number(after.revision)).toBe(Number(before.revision));
  });

  it("tells the room once, on the room's private channel", async () => {
    const { roomId, ids } = await roomWithSongs(3);
    await db.exec(`delete from realtime.sent`);
    await move(host, roomId, ids[2]!, null);
    const messages = await sentMessages(roomId);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ event: "queue_changed", table_name: "room_queue_items" });
  });
});

describe("shuffling the songs still to come", () => {
  it("keeps the played songs and the current one in place, and only mixes the rest", async () => {
    const { roomId, ids } = await roomWithSongs(8);
    await loadSong(host, roomId, ids[2]!, yt(3), 1); // songs 1-3 are played or current
    let changedAtLeastOnce = false;
    for (let run = 0; run < 12; run += 1) {
      await shuffle(host, roomId);
      const after = await order(roomId);
      expect(after.slice(0, 3)).toEqual(ids.slice(0, 3));
      expect([...after.slice(3)].sort()).toEqual([...ids.slice(3)].sort());
      if (after.slice(3).join() !== ids.slice(3).join()) changedAtLeastOnce = true;
    }
    expect(changedAtLeastOnce).toBe(true);
  });

  it("shuffles the whole queue when nothing is loaded", async () => {
    const { roomId, ids } = await roomWithSongs(8);
    let changed = false;
    for (let run = 0; run < 12; run += 1) {
      await shuffle(host, roomId);
      const after = await order(roomId);
      expect([...after].sort()).toEqual([...ids].sort());
      if (after.join() !== ids.join()) changed = true;
    }
    expect(changed).toBe(true);
  });

  it("does nothing, and says nothing, when fewer than two songs are left", async () => {
    const { roomId, ids } = await roomWithSongs(3);
    await loadSong(host, roomId, ids[1]!, yt(2), 1); // only one song after the current one
    await db.exec(`delete from realtime.sent`);
    await shuffle(host, roomId);
    expect(await order(roomId)).toEqual(ids);
    expect(await sentMessages(roomId)).toHaveLength(0);
  });

  it("is for the host and moderators only", async () => {
    const { roomId, ids } = await roomWithSongs(4);
    await shuffle(mod, roomId);
    expect(await errorCode(() => shuffle(member, roomId))).toBe("42501");
    expect(await errorCode(() => shuffle(outsider, roomId))).toBe("42501");
    expect([...(await order(roomId))].sort()).toEqual([...ids].sort());
  });

  it("sends one message when it changes something", async () => {
    const { roomId } = await roomWithSongs(6);
    await db.exec(`delete from realtime.sent`);
    await shuffle(host, roomId);
    expect(await sentMessages(roomId)).toHaveLength(1);
  });
});

describe("repeat", () => {
  it("starts off, and the host and a moderator can change it with the revision check", async () => {
    const { roomId } = await roomWithSongs(2);
    expect((await stateOf(roomId)).repeat_mode).toBe("off");
    expect((await setRepeat(host, roomId, 1, "all")).rows).toHaveLength(1);
    expect((await stateOf(roomId)).repeat_mode).toBe("all");
    expect((await setRepeat(mod, roomId, 2, "one")).rows).toHaveLength(1);
    expect((await stateOf(roomId)).repeat_mode).toBe("one");
  });

  it("refuses a stale revision and a value that is not a repeat mode", async () => {
    const { roomId } = await roomWithSongs(2);
    await setRepeat(host, roomId, 1, "all");
    expect(await errorCode(() => setRepeat(host, roomId, 1, "off"))).toBe("40001"); // stale: someone else got there first
    expect(await errorCode(() => setRepeat(host, roomId, 2, "forever"))).toBe("23514");
    expect((await stateOf(roomId)).repeat_mode).toBe("all");
  });

  it("is not changeable by members or outsiders", async () => {
    const { roomId } = await roomWithSongs(2);
    expect((await setRepeat(member, roomId, 1, "all")).rows).toHaveLength(0);
    expect((await setRepeat(outsider, roomId, 1, "all")).rows).toHaveLength(0);
    expect((await stateOf(roomId)).repeat_mode).toBe("off");
  });

  it("is not changeable in a closed room", async () => {
    const { roomId } = await roomWithSongs(2);
    await q(host, `select public.close_room($1)`, [roomId]);
    expect((await setRepeat(host, roomId, 1, "all")).rows).toHaveLength(0);
  });
});

describe("the activity list", () => {
  it("records who started which song, once per change of song", async () => {
    const { roomId, ids } = await roomWithSongs(3);
    await loadSong(host, roomId, ids[0]!, yt(1), 1);
    await loadSong(mod, roomId, ids[1]!, yt(2), 2);
    const started = (await events(roomId)).filter((event) => event.kind === "track_started");
    expect(started).toEqual([
      { kind: "track_started", actor_id: host, detail: yt(1) },
      { kind: "track_started", actor_id: mod, detail: yt(2) },
    ]);
  });

  it("does not log a pause, a seek, a repeat change or a restart of the same song", async () => {
    const { roomId, ids } = await roomWithSongs(2);
    await loadSong(host, roomId, ids[0]!, yt(1), 1);
    await q(host, `update public.room_playback_state set revision = 2, status = 'paused', anchor_server_time_ms = $2, updated_by = $3 where room_id = $1`, [roomId, Date.now(), host]);
    await q(host, `update public.room_playback_state set revision = 3, position_ms = 5000, anchor_server_time_ms = $2, updated_by = $3 where room_id = $1`, [roomId, Date.now(), host]);
    await setRepeat(host, roomId, 3 + 1, "one");
    await loadSong(host, roomId, ids[0]!, yt(1), 5); // the same song again (repeat one)
    expect((await events(roomId)).filter((event) => event.kind === "track_started")).toHaveLength(1);
  });

  it("does not log removing the loaded song from the queue", async () => {
    const { roomId, ids } = await roomWithSongs(2);
    await loadSong(host, roomId, ids[0]!, yt(1), 1);
    await q(host, `delete from public.room_queue_items where id = $1`, [ids[0]!]);
    expect((await events(roomId)).filter((event) => event.kind === "track_started")).toHaveLength(1);
    expect((await stateOf(roomId)).queue_item_id).toBeNull();
  });

  it("shows members the new lines and shows an outsider nothing", async () => {
    const { roomId, ids } = await roomWithSongs(2);
    await loadSong(host, roomId, ids[0]!, yt(1), 1);
    const asMember = await q<{ kind: string; detail: string | null }>(member, `select kind, detail from public.list_room_events($1, 30)`, [roomId]);
    expect(asMember.rows.find((row) => row.kind === "track_started")?.detail).toBe(yt(1));
    const asOutsider = await q<{ kind: string }>(outsider, `select kind from public.list_room_events($1, 30)`, [roomId]);
    expect(asOutsider.rows).toHaveLength(0);
    const direct = await q(outsider, `select * from public.room_events where room_id = $1`, [roomId]);
    expect(direct.rows).toHaveLength(0);
  });

  it("sends the live update for a new playback row with the repeat mode in it", async () => {
    const { roomId, ids } = await roomWithSongs(2);
    await db.exec(`delete from realtime.sent`);
    await loadSong(host, roomId, ids[0]!, yt(1), 1);
    const sent = (
      await db.query<{ table_name: string; new_row: Record<string, unknown> | null }>(
        `select table_name, new_row from realtime.sent where topic = $1 and table_name = 'room_playback_state' order by id`,
        [`room:${roomId}`],
      )
    ).rows;
    expect(sent.length).toBeGreaterThan(0);
    expect(sent[0]!.new_row).toMatchObject({ revision: 1, repeat_mode: "off", status: "playing" });
  });
});
