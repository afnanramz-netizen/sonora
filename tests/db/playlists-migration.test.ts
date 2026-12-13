/**
 * Tests the REAL migration 4 (personal playlists) in an embedded Postgres
 * (PGlite), after migrations 1 to 3, with the small Supabase stand-ins in tests/db/.
 *
 * What this proves: the SQL is valid and can be run twice; a member can create,
 * rename and delete only their own playlists; private playlists are invisible to
 * everyone else (two different members, plus a visitor who is not signed in);
 * unlisted playlists cannot be found by browsing but open with their exact id;
 * public ones are readable by signed-in members; nobody but the owner can add,
 * move or remove songs; songs keep the order they were added in, moving a song
 * shifts only the ones between; duplicates are skipped; ids must have the right
 * shape; the 100-playlist and 1000-song limits hold; liked songs can be copied
 * into a playlist and a playlist can be duplicated.
 *
 * What this does NOT prove: anything about a live Supabase project. That is
 * tested separately, by running the migration there and trying it as real people.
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
const libraryMigration = read("supabase/migrations/20261213190000_liked_and_recent_tracks.sql");
const playlistsMigration = read("supabase/migrations/20261213210000_playlists.sql");

let db: PGlite;

async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${userId}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

/** Runs as a visitor who is not signed in (the anon role, no user id). */
async function asAnon<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role;`);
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

const SP_A = "4uLU6hMCjMI75M1A2tKUQC";
const SP_B = "7ouMYWpwJ422jRcDASZB7P";
const SP_C = "0VjIjW4GlUZAMYd2vXMi3b";
const YT_A = "dQw4w9WgXcQ";
const YT_B = "9bZkp7q19f0";

type Ref = [provider: string, id: string];
const A: Ref = ["spotify", SP_A];
const B: Ref = ["spotify", SP_B];
const C: Ref = ["spotify", SP_C];
const D: Ref = ["youtube", YT_A];
const E: Ref = ["youtube", YT_B];

async function createPlaylist(userId: string, name: string, visibility = "private", description: string | null = null): Promise<string> {
  return asUser(userId, async () => {
    const result = await db.query<{ id: string }>(
      `insert into public.playlists (owner_id, name, description, visibility) values ($1, $2, $3, $4) returning id`,
      [userId, name, description, visibility],
    );
    return result.rows[0]!.id;
  });
}

async function addTracks(userId: string, playlistId: string, refs: Ref[]): Promise<number> {
  return asUser(userId, async () => {
    const result = await db.query<{ n: number }>(`select public.add_playlist_tracks($1, $2::text[], $3::text[]) as n`, [
      playlistId,
      refs.map((ref) => ref[0]),
      refs.map((ref) => ref[1]),
    ]);
    return result.rows[0]!.n;
  });
}

interface TrackRow {
  track_id: string;
  provider: string;
  provider_track_id: string;
  position: number;
  total: string | number;
}

async function tracksOf(viewer: string, playlistId: string, offset = 0, limit = 50): Promise<TrackRow[]> {
  return asUser(viewer, async () => {
    const result = await db.query<TrackRow>(`select * from public.list_playlist_tracks($1, $2, $3)`, [playlistId, offset, limit]);
    return result.rows;
  });
}

async function orderOf(viewer: string, playlistId: string): Promise<string[]> {
  return (await tracksOf(viewer, playlistId)).map((row) => `${row.provider}:${row.provider_track_id}`);
}

async function like(userId: string, provider: string, id: string, createdAt: string) {
  // Set up as the database owner, so each like can carry an exact time.
  await db.query(`insert into public.user_liked_tracks (user_id, provider, provider_track_id, created_at) values ($1, $2, $3, $4)`, [
    userId,
    provider,
    id,
    createdAt,
  ]);
}

let alice: string;
let bob: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(stubSql);
  await db.exec(realtimeStubSql);
  await db.exec(profilesMigration);
  await db.exec(roomsMigration);
  await db.exec(libraryMigration);
  await db.exec(playlistsMigration);
});

beforeEach(async () => {
  alice = await signUp("Alice");
  bob = await signUp("Bob");
});

afterAll(async () => {
  await db.close();
});

describe("migration", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    await expect(db.exec(playlistsMigration)).resolves.toBeDefined();
    const policies = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_policies where schemaname = 'public' and tablename in ('playlists', 'playlist_tracks')`,
    );
    // playlists: select, insert, update, delete. playlist_tracks: select.
    expect(policies.rows[0]?.n).toBe(5);
  });

  it("enables Row Level Security on both new tables", async () => {
    const result = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class where relname in ('playlists', 'playlist_tracks') order by relname`,
    );
    expect(result.rows).toEqual([
      { relname: "playlist_tracks", relrowsecurity: true },
      { relname: "playlists", relrowsecurity: true },
    ]);
  });

  it("stores no song text: playlist_tracks has only ids, order and a date", async () => {
    const columns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'playlist_tracks' order by column_name`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual(["added_at", "id", "playlist_id", "position", "provider", "provider_track_id"]);
  });

  it("grants the signed-out role nothing: no table access and no function", async () => {
    const id = await createPlaylist(alice, "Mine", "public");
    expect(await errorMessage(() => asAnon(() => db.query(`select * from public.playlists`)))).toMatch(/permission denied/i);
    expect(await errorMessage(() => asAnon(() => db.query(`select * from public.playlist_tracks`)))).toMatch(/permission denied/i);
    expect(await errorMessage(() => asAnon(() => db.query(`select * from public.get_playlist($1)`, [id])))).toMatch(/permission denied/i);
    expect(await errorMessage(() => asAnon(() => db.query(`select * from public.list_playlist_tracks($1)`, [id])))).toMatch(/permission denied/i);
    expect(await errorMessage(() => asAnon(() => db.query(`select public.add_playlist_tracks($1, array['spotify'], array[$2])`, [id, SP_A])))).toMatch(
      /permission denied/i,
    );
  });
});

describe("creating and changing playlists", () => {
  it("lets a member create a playlist, which starts private unless chosen otherwise", async () => {
    const id = await asUser(alice, async () => {
      const result = await db.query<{ id: string }>(`insert into public.playlists (owner_id, name) values ($1, 'Road trip') returning id`, [alice]);
      return result.rows[0]!.id;
    });
    const row = await asUser(alice, () => db.query<{ visibility: string; description: string | null }>(`select visibility, description from public.playlists where id = $1`, [id]));
    expect(row.rows[0]).toEqual({ visibility: "private", description: null });
  });

  it("refuses to create a playlist in someone else's name", async () => {
    const message = await errorMessage(() =>
      asUser(alice, () => db.query(`insert into public.playlists (owner_id, name) values ($1, 'Not mine')`, [bob])),
    );
    expect(message).toMatch(/row-level security/i);
  });

  it.each([
    ["an empty name", ""],
    ["a name of only spaces", "   "],
    ["a name with spaces around it", " Padded "],
    ["a name over 60 characters", "x".repeat(61)],
    ["a name with a line break", "Two\nlines"],
  ])("rejects %s", async (_label, name) => {
    const message = await errorMessage(() => createPlaylist(alice, name));
    expect(message).toMatch(/playlists_name_valid/);
  });

  it("accepts a 60-character name and a 280-character description, and rejects longer or odd ones", async () => {
    await expect(createPlaylist(alice, "n".repeat(60), "private", "d".repeat(280))).resolves.toBeTruthy();
    expect(await errorMessage(() => createPlaylist(alice, "Ok", "private", "d".repeat(281)))).toMatch(/playlists_description_valid/);
    expect(await errorMessage(() => createPlaylist(alice, "Ok", "private", "two\nlines"))).toMatch(/playlists_description_valid/);
    expect(await errorMessage(() => createPlaylist(alice, "Ok", "private", ""))).toMatch(/playlists_description_valid/);
  });

  it("only allows the visibilities private, unlisted and public", async () => {
    expect(await errorMessage(() => createPlaylist(alice, "Odd", "friends"))).toMatch(/playlists_visibility_valid/);
    for (const visibility of ["private", "unlisted", "public"]) {
      await expect(createPlaylist(alice, `Visible ${visibility}`, visibility)).resolves.toBeTruthy();
    }
  });

  it("lets the owner rename, describe and change visibility, and moves updated_at", async () => {
    const id = await createPlaylist(alice, "Before");
    const before = await db.query<{ updated_at: string }>(`select updated_at from public.playlists where id = $1`, [id]);
    await db.query(`select pg_sleep(0.01)`);
    await asUser(alice, () =>
      db.query(`update public.playlists set name = 'After', description = 'Hello', visibility = 'unlisted' where id = $1`, [id]),
    );
    const after = await db.query<{ name: string; description: string; visibility: string; updated_at: string }>(
      `select name, description, visibility, updated_at from public.playlists where id = $1`,
      [id],
    );
    expect(after.rows[0]).toMatchObject({ name: "After", description: "Hello", visibility: "unlisted" });
    expect(new Date(after.rows[0]!.updated_at).getTime()).toBeGreaterThan(new Date(before.rows[0]!.updated_at).getTime());
  });

  it("never lets the owner or the id of a playlist be changed", async () => {
    const id = await createPlaylist(alice, "Mine");
    expect(await errorMessage(() => asUser(alice, () => db.query(`update public.playlists set owner_id = $2 where id = $1`, [id, bob])))).toMatch(
      /permission denied/i,
    );
    expect(await errorMessage(() => asUser(alice, () => db.query(`update public.playlists set id = gen_random_uuid() where id = $1`, [id])))).toMatch(
      /permission denied/i,
    );
  });

  it("deletes a playlist together with its songs", async () => {
    const id = await createPlaylist(alice, "Short lived");
    await addTracks(alice, id, [A, D]);
    await asUser(alice, () => db.query(`delete from public.playlists where id = $1`, [id]));
    const left = await db.query<{ n: number }>(`select count(*)::int as n from public.playlist_tracks where playlist_id = $1`, [id]);
    expect(left.rows[0]?.n).toBe(0);
  });

  it("removes a member's playlists and songs when their account is deleted", async () => {
    const id = await createPlaylist(alice, "Goes with the account");
    await addTracks(alice, id, [A]);
    await db.query(`delete from auth.users where id = $1`, [alice]);
    const left = await db.query<{ p: number; t: number }>(
      `select (select count(*) from public.playlists where id = $1)::int as p, (select count(*) from public.playlist_tracks where playlist_id = $1)::int as t`,
      [id],
    );
    expect(left.rows[0]).toEqual({ p: 0, t: 0 });
  });

  it("limits a member to 100 playlists", async () => {
    const heavy = await signUp("Heavy");
    await db.query(
      `insert into public.playlists (owner_id, name) select $1, 'List ' || g from generate_series(1, 100) g`,
      [heavy],
    );
    expect(await errorMessage(() => createPlaylist(heavy, "One too many"))).toMatch(/too_many_playlists/);
    // Another member is not affected, and deleting one makes room again.
    await expect(createPlaylist(bob, "Fine")).resolves.toBeTruthy();
    await asUser(heavy, () => db.query(`delete from public.playlists where name = 'List 1'`));
    await expect(createPlaylist(heavy, "Room again")).resolves.toBeTruthy();
  });
});

describe("who can see a playlist", () => {
  it("keeps a private playlist and its songs invisible to everyone but the owner", async () => {
    const id = await createPlaylist(alice, "Secret");
    await addTracks(alice, id, [A, D]);

    await asUser(bob, async () => {
      expect((await db.query(`select * from public.playlists where id = $1`, [id])).rows).toHaveLength(0);
      expect((await db.query(`select * from public.playlist_tracks where playlist_id = $1`, [id])).rows).toHaveLength(0);
      expect((await db.query(`select * from public.get_playlist($1)`, [id])).rows).toHaveLength(0);
      expect((await db.query(`select * from public.list_playlist_tracks($1)`, [id])).rows).toHaveLength(0);
    });
    expect(await orderOf(alice, id)).toEqual([`spotify:${SP_A}`, `youtube:${YT_A}`]);
  });

  it("makes a private playlist look the same as one that does not exist", async () => {
    const id = await createPlaylist(alice, "Secret");
    const ghost = "00000000-0000-4000-8000-000000000000";
    await asUser(bob, async () => {
      expect((await db.query(`select * from public.get_playlist($1)`, [id])).rows).toEqual((await db.query(`select * from public.get_playlist($1)`, [ghost])).rows);
    });
  });

  it("lets signed-in members read a public playlist, but never change it", async () => {
    const id = await createPlaylist(alice, "For everyone", "public");
    await addTracks(alice, id, [A, B]);

    await asUser(bob, async () => {
      const listed = await db.query<{ name: string }>(`select name from public.playlists where owner_id = $1`, [alice]);
      expect(listed.rows.map((row) => row.name)).toEqual(["For everyone"]);
      const direct = await db.query(`select * from public.playlist_tracks where playlist_id = $1`, [id]);
      expect(direct.rows).toHaveLength(2);
    });
    expect(await orderOf(bob, id)).toEqual([`spotify:${SP_A}`, `spotify:${SP_B}`]);

    // Changing or deleting: no row is touched.
    await asUser(bob, async () => {
      const renamed = await db.query(`update public.playlists set name = 'Hijacked' where id = $1 returning id`, [id]);
      expect(renamed.rows).toHaveLength(0);
      const removed = await db.query(`delete from public.playlists where id = $1 returning id`, [id]);
      expect(removed.rows).toHaveLength(0);
    });
    const still = await db.query<{ name: string }>(`select name from public.playlists where id = $1`, [id]);
    expect(still.rows[0]?.name).toBe("For everyone");
  });

  it("shows the owner's display name on a shared playlist, and none on a private one", async () => {
    const shared = await createPlaylist(alice, "Shared", "public");
    const hidden = await createPlaylist(alice, "Hidden");
    const row = await asUser(bob, () => db.query<{ owner_name: string | null; is_owner: boolean }>(`select owner_name, is_owner from public.get_playlist($1)`, [shared]));
    expect(row.rows[0]).toEqual({ owner_name: "Alice", is_owner: false });
    const own = await asUser(alice, () => db.query<{ owner_name: string | null; is_owner: boolean }>(`select owner_name, is_owner from public.get_playlist($1)`, [hidden]));
    expect(own.rows[0]).toEqual({ owner_name: null, is_owner: true });
  });

  it("opens an unlisted playlist only with its exact id, and cannot be found by browsing", async () => {
    const id = await createPlaylist(alice, "Link only", "unlisted");
    await addTracks(alice, id, [A]);

    await asUser(bob, async () => {
      // Browsing the tables shows nothing.
      expect((await db.query(`select * from public.playlists where owner_id = $1`, [alice])).rows).toHaveLength(0);
      expect((await db.query(`select * from public.playlist_tracks where playlist_id = $1`, [id])).rows).toHaveLength(0);
      // With the id it opens.
      const opened = await db.query<{ name: string; visibility: string; track_count: number; is_owner: boolean }>(
        `select name, visibility, track_count, is_owner from public.get_playlist($1)`,
        [id],
      );
      expect(opened.rows[0]).toEqual({ name: "Link only", visibility: "unlisted", track_count: 1, is_owner: false });
    });
    expect(await orderOf(bob, id)).toEqual([`spotify:${SP_A}`]);
  });

  it("stops an unlisted link working as soon as the playlist is made private again", async () => {
    const id = await createPlaylist(alice, "Link only", "unlisted");
    await addTracks(alice, id, [A]);
    expect(await orderOf(bob, id)).toHaveLength(1);
    await asUser(alice, () => db.query(`update public.playlists set visibility = 'private' where id = $1`, [id]));
    expect(await orderOf(bob, id)).toHaveLength(0);
    await asUser(bob, async () => {
      expect((await db.query(`select * from public.get_playlist($1)`, [id])).rows).toHaveLength(0);
    });
  });

  it("returns pages of a readable playlist with the full total", async () => {
    const id = await createPlaylist(alice, "Paged", "public");
    await db.query(
      `insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position)
       select $1, 'youtube', 'v' || lpad(g::text, 10, '0'), g from generate_series(1, 45) g`,
      [id],
    );
    const first = await tracksOf(bob, id, 0, 20);
    const last = await tracksOf(bob, id, 40, 20);
    expect(first).toHaveLength(20);
    expect(first[0]).toMatchObject({ position: 1, provider_track_id: "v0000000001" });
    expect(Number(first[0]?.total)).toBe(45);
    expect(last).toHaveLength(5);
    // A page larger than the cap is cut to 50.
    expect(await tracksOf(bob, id, 0, 5000)).toHaveLength(45);
  });
});

describe("changing a playlist's songs", () => {
  it("adds songs to the end in the order given, and says how many were added", async () => {
    const id = await createPlaylist(alice, "Ordered");
    expect(await addTracks(alice, id, [A, D])).toBe(2);
    expect(await addTracks(alice, id, [B])).toBe(1);
    expect(await orderOf(alice, id)).toEqual([`spotify:${SP_A}`, `youtube:${YT_A}`, `spotify:${SP_B}`]);
  });

  it("skips songs that are already there, including repeats inside one request", async () => {
    const id = await createPlaylist(alice, "No repeats");
    await addTracks(alice, id, [A]);
    expect(await addTracks(alice, id, [A, B, B, D])).toBe(2);
    expect(await orderOf(alice, id)).toEqual([`spotify:${SP_A}`, `spotify:${SP_B}`, `youtube:${YT_A}`]);
    expect(await addTracks(alice, id, [A])).toBe(0);
  });

  it("allows the same song in different playlists", async () => {
    const one = await createPlaylist(alice, "One");
    const two = await createPlaylist(alice, "Two");
    await addTracks(alice, one, [A]);
    await expect(addTracks(alice, two, [A])).resolves.toBe(1);
  });

  it("moves updated_at when songs are added", async () => {
    const id = await createPlaylist(alice, "Activity");
    const before = await db.query<{ updated_at: string }>(`select updated_at from public.playlists where id = $1`, [id]);
    await db.query(`select pg_sleep(0.01)`);
    await addTracks(alice, id, [A]);
    const after = await db.query<{ updated_at: string }>(`select updated_at from public.playlists where id = $1`, [id]);
    expect(new Date(after.rows[0]!.updated_at).getTime()).toBeGreaterThan(new Date(before.rows[0]!.updated_at).getTime());
  });

  it.each([
    ["a Spotify id that is too short", ["spotify", "short"]],
    ["a YouTube id with the wrong length", ["youtube", "tooshort"]],
    ["a Spotify id with punctuation", ["spotify", "4uLU6hMCjMI75M1A2tKU;'"]],
    ["a provider that is not allowed", ["sonora", "00000000-0000-4000-8000-000000000000"]],
    ["free text where an id belongs", ["youtube", "<script>x</script>"]],
  ])("rejects %s", async (_label, ref) => {
    const id = await createPlaylist(alice, "Strict");
    const message = await errorMessage(() => addTracks(alice, id, [ref as Ref]));
    expect(message).toMatch(/playlist_tracks_(provider_valid|id_format)/);
    expect(await orderOf(alice, id)).toEqual([]);
  });

  it("rejects empty, mismatched and oversized requests", async () => {
    const id = await createPlaylist(alice, "Shapes");
    expect(await errorMessage(() => addTracks(alice, id, []))).toMatch(/invalid_tracks/);
    expect(
      await errorMessage(() => asUser(alice, () => db.query(`select public.add_playlist_tracks($1, array['spotify','youtube'], array[$2])`, [id, SP_A]))),
    ).toMatch(/invalid_tracks/);
    const many: Ref[] = Array.from({ length: 51 }, (_, i) => ["youtube", `v${String(i).padStart(10, "0")}`]);
    expect(await errorMessage(() => addTracks(alice, id, many))).toMatch(/invalid_tracks/);
  });

  it("refuses direct writes to the songs table: songs change only through the functions", async () => {
    const id = await createPlaylist(alice, "Locked");
    await addTracks(alice, id, [A]);
    expect(
      await errorMessage(() =>
        asUser(alice, () => db.query(`insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position) values ($1, 'spotify', $2, 9)`, [id, SP_B])),
      ),
    ).toMatch(/permission denied/i);
    expect(await errorMessage(() => asUser(alice, () => db.query(`update public.playlist_tracks set position = 5 where playlist_id = $1`, [id])))).toMatch(
      /permission denied/i,
    );
    expect(await errorMessage(() => asUser(alice, () => db.query(`delete from public.playlist_tracks where playlist_id = $1`, [id])))).toMatch(
      /permission denied/i,
    );
  });

  it("refuses everyone but the owner: add, move and remove on someone else's playlist", async () => {
    for (const visibility of ["private", "unlisted", "public"]) {
      const id = await createPlaylist(alice, `Alice ${visibility}`, visibility);
      await addTracks(alice, id, [A, B]);
      const rows = await tracksOf(alice, id);
      const [first, second] = [rows[0]!.track_id, rows[1]!.track_id];

      expect(await errorMessage(() => addTracks(bob, id, [D]))).toMatch(/playlist_not_found/);
      expect(
        await errorMessage(() => asUser(bob, () => db.query(`select public.move_playlist_track($1, $2, $3)`, [id, first, second]))),
      ).toMatch(/playlist_not_found/);
      expect(await errorMessage(() => asUser(bob, () => db.query(`select public.remove_playlist_track($1, $2)`, [id, first])))).toMatch(
        /playlist_not_found/,
      );
      expect(await orderOf(alice, id)).toEqual([`spotify:${SP_A}`, `spotify:${SP_B}`]);
    }
  });

  it("refuses everything when nobody is signed in as a member", async () => {
    const id = await createPlaylist(alice, "Mine");
    const message = await errorMessage(async () => {
      await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '', false);`);
      try {
        await db.query(`select public.add_playlist_tracks($1, array['spotify'], array[$2])`, [id, SP_A]);
      } finally {
        await db.exec(`reset role;`);
      }
    });
    expect(message).toMatch(/not_signed_in/);
  });

  it("moves a song down and up, shifting only the songs in between", async () => {
    const id = await createPlaylist(alice, "Movable");
    await addTracks(alice, id, [A, B, C, D, E]);
    const rows = await tracksOf(alice, id);
    const idOf = (ref: Ref) => rows.find((row) => row.provider === ref[0] && row.provider_track_id === ref[1])!.track_id;
    const move = (track: Ref, target: Ref) =>
      asUser(alice, () => db.query(`select public.move_playlist_track($1, $2, $3)`, [id, idOf(track), idOf(target)]));
    const keys = (refs: Ref[]) => refs.map((ref) => `${ref[0]}:${ref[1]}`);

    await move(A, C); // A goes to C's place: B, C, A, D, E
    expect(await orderOf(alice, id)).toEqual(keys([B, C, A, D, E]));
    await move(E, B); // E goes to the front: E, B, C, A, D
    expect(await orderOf(alice, id)).toEqual(keys([E, B, C, A, D]));
    await move(C, C); // nothing to do
    expect(await orderOf(alice, id)).toEqual(keys([E, B, C, A, D]));
    await move(B, D); // B goes to the end: E, C, A, D, B
    expect(await orderOf(alice, id)).toEqual(keys([E, C, A, D, B]));

    const positions = (await tracksOf(alice, id)).map((row) => row.position);
    expect(positions).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps moving correctly after a song was removed (a gap in the numbers)", async () => {
    const id = await createPlaylist(alice, "Gappy");
    await addTracks(alice, id, [A, B, C, D]);
    const rows = await tracksOf(alice, id);
    const idOf = (ref: Ref) => rows.find((row) => row.provider === ref[0] && row.provider_track_id === ref[1])!.track_id;

    const removed = await asUser(alice, () => db.query<{ removed: boolean }>(`select public.remove_playlist_track($1, $2) as removed`, [id, idOf(B)]));
    expect(removed.rows[0]?.removed).toBe(true);
    expect(await orderOf(alice, id)).toEqual([`spotify:${SP_A}`, `spotify:${SP_C}`, `youtube:${YT_A}`]);

    await asUser(alice, () => db.query(`select public.move_playlist_track($1, $2, $3)`, [id, idOf(D), idOf(A)]));
    expect(await orderOf(alice, id)).toEqual([`youtube:${YT_A}`, `spotify:${SP_A}`, `spotify:${SP_C}`]);

    // Adding after a gap still goes to the end.
    await addTracks(alice, id, [E]);
    expect(await orderOf(alice, id)).toEqual([`youtube:${YT_A}`, `spotify:${SP_A}`, `spotify:${SP_C}`, `youtube:${YT_B}`]);
  });

  it("refuses to move a song using a song from another playlist, or one that is gone", async () => {
    const one = await createPlaylist(alice, "One");
    const two = await createPlaylist(alice, "Two");
    await addTracks(alice, one, [A, B]);
    await addTracks(alice, two, [C]);
    const oneRows = await tracksOf(alice, one);
    const twoRows = await tracksOf(alice, two);
    expect(
      await errorMessage(() => asUser(alice, () => db.query(`select public.move_playlist_track($1, $2, $3)`, [one, oneRows[0]!.track_id, twoRows[0]!.track_id]))),
    ).toMatch(/playlist_track_not_found/);
    expect(
      await errorMessage(() =>
        asUser(alice, () => db.query(`select public.move_playlist_track($1, $2, gen_random_uuid())`, [one, oneRows[0]!.track_id])),
      ),
    ).toMatch(/playlist_track_not_found/);
  });

  it("says nothing was removed when the song is already gone", async () => {
    const id = await createPlaylist(alice, "Twice");
    await addTracks(alice, id, [A]);
    const rows = await tracksOf(alice, id);
    const remove = () => asUser(alice, () => db.query<{ removed: boolean }>(`select public.remove_playlist_track($1, $2) as removed`, [id, rows[0]!.track_id]));
    expect((await remove()).rows[0]?.removed).toBe(true);
    expect((await remove()).rows[0]?.removed).toBe(false);
  });

  it("holds at 1000 songs: one more is refused and nothing from that request is kept", async () => {
    const id = await createPlaylist(alice, "Full");
    await db.query(
      `insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position)
       select $1, 'youtube', 'v' || lpad(g::text, 10, '0'), g from generate_series(1, 999) g`,
      [id],
    );
    await expect(addTracks(alice, id, [A])).resolves.toBe(1); // song 1000
    expect(await errorMessage(() => addTracks(alice, id, [B, D]))).toMatch(/too_many_playlist_tracks/);
    const count = await db.query<{ n: number }>(`select count(*)::int as n from public.playlist_tracks where playlist_id = $1`, [id]);
    expect(count.rows[0]?.n).toBe(1000);
  });

  it("never lets two songs share a place", async () => {
    const id = await createPlaylist(alice, "Unique places");
    await addTracks(alice, id, [A, B]);
    const message = await errorMessage(() =>
      db.query(`insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position) values ($1, 'spotify', $2, 1)`, [id, SP_C]),
    );
    expect(message).toMatch(/playlist_tracks_unique_position/);
  });
});

describe("liked songs and playlists", () => {
  it("copies liked songs into a playlist, newest first, and skips songs already there", async () => {
    await like(alice, "spotify", SP_A, "2026-01-01T00:00:00Z");
    await like(alice, "youtube", YT_A, "2026-03-01T00:00:00Z");
    await like(alice, "spotify", SP_B, "2026-02-01T00:00:00Z");
    const id = await createPlaylist(alice, "From likes");
    await addTracks(alice, id, [B]);

    const result = await asUser(alice, () => db.query<{ r: { added: number; truncated: boolean } }>(`select public.add_liked_to_playlist($1) as r`, [id]));
    expect(result.rows[0]?.r).toEqual({ added: 2, truncated: false });
    // B was already there; the others follow, newest like first.
    expect(await orderOf(alice, id)).toEqual([`spotify:${SP_B}`, `youtube:${YT_A}`, `spotify:${SP_A}`]);
  });

  it("can copy only one provider's liked songs", async () => {
    await like(alice, "spotify", SP_A, "2026-01-01T00:00:00Z");
    await like(alice, "youtube", YT_A, "2026-03-01T00:00:00Z");
    const id = await createPlaylist(alice, "Only YouTube");
    const result = await asUser(alice, () => db.query<{ r: { added: number } }>(`select public.add_liked_to_playlist($1, 'youtube') as r`, [id]));
    expect(result.rows[0]?.r.added).toBe(1);
    expect(await orderOf(alice, id)).toEqual([`youtube:${YT_A}`]);
    expect(await errorMessage(() => asUser(alice, () => db.query(`select public.add_liked_to_playlist($1, 'sonora')`, [id])))).toMatch(/invalid_tracks/);
  });

  it("copies only the caller's own likes, never another member's", async () => {
    await like(bob, "spotify", SP_C, "2026-01-01T00:00:00Z");
    const id = await createPlaylist(alice, "Mine only");
    const result = await asUser(alice, () => db.query<{ r: { added: number } }>(`select public.add_liked_to_playlist($1) as r`, [id]));
    expect(result.rows[0]?.r.added).toBe(0);
    expect(await orderOf(alice, id)).toEqual([]);
  });

  it("refuses to copy likes into a playlist that is not yours", async () => {
    await like(bob, "spotify", SP_C, "2026-01-01T00:00:00Z");
    const id = await createPlaylist(alice, "Alice's", "public");
    expect(await errorMessage(() => asUser(bob, () => db.query(`select public.add_liked_to_playlist($1)`, [id])))).toMatch(/playlist_not_found/);
  });

  it("reports when not every liked song fit under the 1000-song limit", async () => {
    await db.query(
      `insert into public.user_liked_tracks (user_id, provider, provider_track_id, created_at)
       select $1, 'youtube', 'l' || lpad(g::text, 10, '0'), now() - (g || ' minutes')::interval from generate_series(1, 30) g`,
      [alice],
    );
    const id = await createPlaylist(alice, "Nearly full");
    await db.query(
      `insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position)
       select $1, 'youtube', 'v' || lpad(g::text, 10, '0'), g from generate_series(1, 990) g`,
      [id],
    );
    const result = await asUser(alice, () => db.query<{ r: { added: number; truncated: boolean } }>(`select public.add_liked_to_playlist($1) as r`, [id]));
    expect(result.rows[0]?.r).toEqual({ added: 10, truncated: true });
    const count = await db.query<{ n: number }>(`select count(*)::int as n from public.playlist_tracks where playlist_id = $1`, [id]);
    expect(count.rows[0]?.n).toBe(1000);
    // The newest ten likes made it in.
    const newest = await db.query<{ provider_track_id: string }>(
      `select provider_track_id from public.playlist_tracks where playlist_id = $1 and position > 990 order by position`,
      [id],
    );
    expect(newest.rows[0]?.provider_track_id).toBe("l0000000001");
  });

  it("shares liked songs by making a new playlist with the chosen visibility", async () => {
    await like(alice, "spotify", SP_A, "2026-01-01T00:00:00Z");
    await like(alice, "youtube", YT_A, "2026-02-01T00:00:00Z");
    const result = await asUser(alice, () =>
      db.query<{ r: { id: string; added: number; truncated: boolean } }>(`select public.create_playlist_from_liked('My liked songs', 'unlisted') as r`),
    );
    const { id, added, truncated } = result.rows[0]!.r;
    expect({ added, truncated }).toEqual({ added: 2, truncated: false });
    expect(await orderOf(bob, id)).toEqual([`youtube:${YT_A}`, `spotify:${SP_A}`]); // bob opens it by link

    const row = await db.query<{ owner_id: string; visibility: string }>(`select owner_id, visibility from public.playlists where id = $1`, [id]);
    expect(row.rows[0]).toEqual({ owner_id: alice, visibility: "unlisted" });
  });

  it("is a copy, not a live view: liking more later does not change the shared playlist", async () => {
    await like(alice, "spotify", SP_A, "2026-01-01T00:00:00Z");
    const result = await asUser(alice, () => db.query<{ r: { id: string } }>(`select public.create_playlist_from_liked('Snapshot', 'public') as r`));
    await like(alice, "youtube", YT_A, "2026-02-01T00:00:00Z");
    expect(await orderOf(bob, result.rows[0]!.r.id)).toEqual([`spotify:${SP_A}`]);
  });

  it("creates nothing when there are no liked songs to share", async () => {
    const message = await errorMessage(() => asUser(alice, () => db.query(`select public.create_playlist_from_liked('Nothing', 'public')`)));
    expect(message).toMatch(/no_liked_tracks/);
    const left = await db.query<{ n: number }>(`select count(*)::int as n from public.playlists where owner_id = $1`, [alice]);
    expect(left.rows[0]?.n).toBe(0);
  });

  it("rejects a bad name or visibility when sharing liked songs, and leaves nothing behind", async () => {
    await like(alice, "spotify", SP_A, "2026-01-01T00:00:00Z");
    expect(await errorMessage(() => asUser(alice, () => db.query(`select public.create_playlist_from_liked('', 'public')`)))).toMatch(/playlists_name_valid/);
    expect(await errorMessage(() => asUser(alice, () => db.query(`select public.create_playlist_from_liked('Ok', 'everyone')`)))).toMatch(
      /playlists_visibility_valid/,
    );
    const left = await db.query<{ n: number }>(`select count(*)::int as n from public.playlists where owner_id = $1`, [alice]);
    expect(left.rows[0]?.n).toBe(0);
  });
});

describe("duplicating a playlist", () => {
  it("copies a playlist into a private one of the caller's, in the same order", async () => {
    const source = await createPlaylist(alice, "Original", "public", "A description");
    await addTracks(alice, source, [A, D, B]);
    const copy = await asUser(bob, () => db.query<{ id: string }>(`select public.duplicate_playlist($1, 'Copy of Original') as id`, [source]));
    const id = copy.rows[0]!.id;

    expect(await orderOf(bob, id)).toEqual([`spotify:${SP_A}`, `youtube:${YT_A}`, `spotify:${SP_B}`]);
    const row = await db.query<{ owner_id: string; name: string; visibility: string; description: string }>(
      `select owner_id, name, visibility, description from public.playlists where id = $1`,
      [id],
    );
    expect(row.rows[0]).toEqual({ owner_id: bob, name: "Copy of Original", visibility: "private", description: "A description" });
    // Alice cannot see Bob's private copy; the original is untouched.
    expect(await orderOf(alice, id)).toEqual([]);
    expect(await orderOf(alice, source)).toHaveLength(3);
  });

  it("can copy an unlisted playlist by its id, and the owner's own private one", async () => {
    const link = await createPlaylist(alice, "Link", "unlisted");
    await addTracks(alice, link, [A]);
    await expect(asUser(bob, () => db.query(`select public.duplicate_playlist($1, 'Mine now')`, [link]))).resolves.toBeDefined();
    const own = await createPlaylist(bob, "Own");
    await expect(asUser(bob, () => db.query(`select public.duplicate_playlist($1, 'Own again')`, [own]))).resolves.toBeDefined();
  });

  it("refuses to copy someone else's private playlist, or one that does not exist", async () => {
    const secret = await createPlaylist(alice, "Secret");
    await addTracks(alice, secret, [A]);
    expect(await errorMessage(() => asUser(bob, () => db.query(`select public.duplicate_playlist($1, 'Stolen')`, [secret])))).toMatch(/playlist_not_found/);
    expect(
      await errorMessage(() => asUser(bob, () => db.query(`select public.duplicate_playlist('00000000-0000-4000-8000-000000000000', 'None')`))),
    ).toMatch(/playlist_not_found/);
    const left = await db.query<{ n: number }>(`select count(*)::int as n from public.playlists where owner_id = $1`, [bob]);
    expect(left.rows[0]?.n).toBe(0);
  });

  it("counts a copy towards the 100-playlist limit", async () => {
    const heavy = await signUp("Heavy");
    await db.query(`insert into public.playlists (owner_id, name) select $1, 'List ' || g from generate_series(1, 100) g`, [heavy]);
    const source = await createPlaylist(alice, "Public one", "public");
    expect(await errorMessage(() => asUser(heavy, () => db.query(`select public.duplicate_playlist($1, 'One too many')`, [source])))).toMatch(
      /too_many_playlists/,
    );
  });
});
