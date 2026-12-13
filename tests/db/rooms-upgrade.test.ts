/**
 * The upgrade path: rooms, members, a queue and playback made under the OLD
 * schema (migrations 1 and 2) must survive migrations 6 and 7 and keep working.
 * This is the situation of the live database. Embedded Postgres only; it says
 * nothing about a live Supabase project (see harness.ts).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, errorMessage, signUp } = harness(() => db);

let host: string;
let member: string;
let newcomer: string;
let spotifyRoom: string;
let youtubeRoom: string;
let oldCode: string;
const YT = "dQw4w9WgXcQ";
const SP = "4uLU6hMCjMI75M1A2tKUQC";

beforeAll(async () => {
  db = await createDb([MIGRATIONS.profiles, MIGRATIONS.rooms]);
  host = await signUp("Old Host");
  member = await signUp("Old Member");
  newcomer = await signUp("New Person");

  // Made exactly as the old app made them: only the old columns.
  const insertRoom = (name: string, isPrivate: boolean, source: string) =>
    asUser(host, async () =>
      (await db.query<{ id: string }>(
        `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', $3, $4) returning id`,
        [host, name, isPrivate, source],
      )).rows[0]!.id,
    );
  spotifyRoom = await insertRoom("Old Spotify Room", false, "spotify");
  youtubeRoom = await insertRoom("Old YouTube Room", true, "youtube");
  oldCode = (await db.query<{ code: string }>(`select code from public.room_invites where room_id = $1`, [youtubeRoom])).rows[0]!.code;
  await asUser(member, () => db.query(`select public.join_room_by_code($1)`, [oldCode]));
  await asUser(host, () =>
    db.query(`insert into public.room_queue_items (room_id, provider, provider_item_id, label, added_by) values ($1, 'youtube', $2, 'Old song', $3)`, [youtubeRoom, YT, host]),
  );
  await asUser(host, () =>
    db.query(`insert into public.room_queue_items (room_id, provider, provider_item_id, added_by) values ($1, 'spotify', $2, $3)`, [spotifyRoom, SP, host]),
  );

  await db.exec(MIGRATIONS.friends);
  await db.exec(MIGRATIONS.invitations);
});
afterAll(async () => {
  await db.close();
});

describe("upgrading a database that already has rooms", () => {
  it("keeps every room, member, queue item and playback row", async () => {
    const counts = await db.query<{ rooms: number; members: number; items: number; state: number }>(
      `select (select count(*) from public.rooms where id in ($1, $2))::int as rooms,
              (select count(*) from public.room_members where room_id in ($1, $2))::int as members,
              (select count(*) from public.room_queue_items where room_id in ($1, $2))::int as items,
              (select count(*) from public.room_playback_state where room_id in ($1, $2))::int as state`,
      [spotifyRoom, youtubeRoom],
    );
    expect(counts.rows[0]).toEqual({ rooms: 2, members: 3, items: 2, state: 1 });
  });

  it("fills the new settings with what the old code behaved like", async () => {
    const rows = await db.query<Record<string, unknown>>(`select * from public.rooms where id in ($1, $2) order by name`, [spotifyRoom, youtubeRoom]);
    for (const row of rows.rows) {
      expect(row).toMatchObject({ status: "open", closed_at: null, max_members: 50, invite_policy: "managers", links_enabled: true, mods_can_remove: true, description: null, cover_path: null });
    }
    // The privacy and the source chosen at creation are untouched.
    expect(rows.rows.map((row) => [row.name, row.is_private, row.music_source])).toEqual([
      ["Old Spotify Room", false, "spotify"],
      ["Old YouTube Room", true, "youtube"],
    ]);
  });

  it("keeps the old permanent code working", async () => {
    const joined = await asUser(newcomer, async () => (await db.query<{ join_room_by_code: string }>(`select public.join_room_by_code($1)`, [oldCode])).rows[0]!.join_room_by_code);
    expect(joined).toBe(youtubeRoom);
    expect(await asUser(host, async () => (await db.query<{ room_has_old_code: boolean }>(`select public.room_has_old_code($1)`, [youtubeRoom])).rows[0]!.room_has_old_code)).toBe(true);
  });

  it("keeps the queue and playback rules working for the old rooms", async () => {
    await expect(
      asUser(member, () => db.query(`insert into public.room_queue_items (room_id, provider, provider_item_id, label, added_by) values ($1, 'youtube', '9bZkp7q19f0', null, $2)`, [youtubeRoom, member])),
    ).resolves.toBeDefined();
    const updated = await asUser(host, () =>
      db.query(`update public.room_playback_state set revision = 1, status = 'playing', anchor_server_time_ms = $2, updated_by = $3 where room_id = $1 returning room_id`, [youtubeRoom, Date.now(), host]),
    );
    expect(updated.rows).toHaveLength(1);
    expect(await errorMessage(() => asUser(member, () => db.query(`update public.rooms set music_source = 'spotify' where id = $1`, [youtubeRoom])))).toContain("permission denied");
  });

  it("shows the old public room in discovery, with its host", async () => {
    const rows = await asUser(newcomer, async () => (await db.query<{ name: string; host_display_name: string; member_count: number }>(`select * from public.discover_rooms('Old Spotify')`)).rows);
    expect(rows).toMatchObject([{ name: "Old Spotify Room", host_display_name: "Old Host", member_count: 1 }]);
  });

  it("gives the old host the new powers over the old room", async () => {
    await asUser(host, () => db.query(`select public.set_member_role($1, $2, 'co_host')`, [youtubeRoom, member]));
    await asUser(host, () => db.query(`update public.rooms set description = 'Upgraded', max_members = 10 where id = $1`, [youtubeRoom]));
    const row = await db.query<{ description: string; max_members: number }>(`select description, max_members from public.rooms where id = $1`, [youtubeRoom]);
    expect(row.rows[0]).toEqual({ description: "Upgraded", max_members: 10 });
  });

  it("can run both new migrations again on the upgraded data", async () => {
    await expect(db.exec(MIGRATIONS.friends)).resolves.toBeDefined();
    await expect(db.exec(MIGRATIONS.invitations)).resolves.toBeDefined();
    const room = await db.query<{ n: number }>(`select count(*)::int as n from public.rooms where id in ($1, $2)`, [spotifyRoom, youtubeRoom]);
    expect(room.rows[0]?.n).toBe(2);
  });
});
