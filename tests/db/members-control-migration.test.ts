/**
 * Migration 23 (20261220100000_members_control_playback.sql): every member of an open room may change what plays.
 * The old rule is shown first, then the new one, then the rehearsed rollback. Run against the real schema.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb, harness } from "./harness";

const DIR = join(process.cwd(), "supabase/migrations");
const NEW_FILE = "20261220100000_members_control_playback.sql";
const EARLIER = readdirSync(DIR).filter((file) => file.endsWith(".sql") && file < NEW_FILE).sort();
const UP = readFileSync(join(DIR, NEW_FILE), "utf8");
const DOWN = readFileSync(join(process.cwd(), "supabase/rollbacks/20261220100000_members_control_playback.down.sql"), "utf8");

let db: PGlite;
const { asUser, asAnon, signUp } = harness(() => db);
let host: string;
let member: string;
let stranger: string;
let room: string;

/** A private YouTube room hosted by Hana, with Mo in it. */
async function makeRoom(name: string): Promise<string> {
  const made = await asUser(host, () =>
    db.query<{ id: string }>(
      `insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', true, 'youtube') returning id`,
      [host, name],
    ),
  );
  const id = made.rows[0]!.id;
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'host') on conflict do nothing`, [id, host]);
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member')`, [id, member]);
  return id;
}

/** Tries to change a room's song state as this person; true when a row was really changed. */
async function changes(user: string, target = room): Promise<boolean> {
  const result = await asUser(user, () =>
    db.query(
      `update public.room_playback_state
          set revision = revision + 1, updated_by = $2, anchor_server_time_ms = (extract(epoch from clock_timestamp()) * 1000)::bigint
        where room_id = $1 returning revision`,
      [target, user],
    ),
  );
  return result.rows.length === 1;
}

beforeAll(async () => {
  db = await createDb(EARLIER.map((file) => readFileSync(join(DIR, file), "utf8")));
  host = await signUp("Hana");
  member = await signUp("Mo");
  stranger = await signUp("Sam");
  room = await makeRoom("Room");
}, 120_000);
afterAll(async () => {
  await db?.close();
});

describe("migration 23: everyone in a room may change the song", () => {
  it("BEFORE: the host can, a member cannot", async () => {
    expect(await changes(host)).toBe(true);
    expect(await changes(member)).toBe(false);
  });

  it("AFTER: a member can too, and someone who is not in the room still cannot", async () => {
    await db.exec(UP);
    await db.exec(UP); // safe to run twice
    expect(await changes(member)).toBe(true);
    expect(await changes(host)).toBe(true);
    expect(await changes(stranger)).toBe(false);
    const said = await asUser(member, () => db.query<{ yes: boolean }>(`select public.members_can_control_playback() as yes`));
    expect(said.rows[0]!.yes).toBe(true);
    await expect(asAnon(() => db.query(`select public.members_can_control_playback()`))).rejects.toThrow();
  });

  it("a closed room takes no changes from anyone", async () => {
    const closed = await makeRoom("Closed room");
    await asUser(host, () => db.query(`select public.close_room($1)`, [closed]));
    // Refused either way: no row is changed, or the database says why.
    await expect(changes(member, closed).catch(() => false)).resolves.toBe(false);
    await expect(changes(host, closed).catch(() => false)).resolves.toBe(false);
  });

  it("ROLLBACK: the old rule is back and the marker is gone", async () => {
    await db.exec(DOWN);
    expect(await changes(member)).toBe(false);
    expect(await changes(host)).toBe(true);
    await expect(asUser(member, () => db.query(`select public.members_can_control_playback()`))).rejects.toThrow();
  });
});
