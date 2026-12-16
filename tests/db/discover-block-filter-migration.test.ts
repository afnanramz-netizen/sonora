/**
 * Migration 22 (20261216100000_discover_block_filter.sql): a public room is not listed to someone its host has
 * blocked, or who has blocked its host. Run against the real schema (every earlier migration) in an embedded
 * Postgres. The gap is shown first, then the fix, then the rehearsed rollback.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb, harness } from "./harness";

const DIR = join(process.cwd(), "supabase/migrations");
const NEW_FILE = "20261216100000_discover_block_filter.sql";
const EARLIER = readdirSync(DIR).filter((file) => file.endsWith(".sql") && file < NEW_FILE).sort();
const UP = readFileSync(join(DIR, NEW_FILE), "utf8");
const DOWN = readFileSync(join(process.cwd(), "supabase/rollbacks/20261216100000_discover_block_filter.down.sql"), "utf8");

let db: PGlite;
const { asUser, asAnon, signUp } = harness(() => db);
let alice: string;
let bob: string;
let cara: string;

type Row = { name: string; total_count: string | number; host_display_name: string };
const listFor = async (user: string) => (await asUser(user, () => db.query<Row>(`select * from public.discover_rooms() order by name`))).rows;
const namesFor = async (user: string) => (await listFor(user)).map((row) => row.name);

async function publicRoom(host: string, name: string) {
  const made = await asUser(host, () =>
    db.query<{ id: string }>(`insert into public.rooms (host_id, name, category, is_private, music_source) values ($1, $2, 'Music', false, 'spotify') returning id`, [host, name]),
  );
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'host') on conflict do nothing`, [made.rows[0]!.id, host]);
}

beforeAll(async () => {
  db = await createDb(EARLIER.map((file) => readFileSync(join(DIR, file), "utf8")));
  alice = await signUp("Alice");
  bob = await signUp("Bob");
  cara = await signUp("Cara");
  await publicRoom(alice, "Alice room");
  await publicRoom(bob, "Bob room");
  await publicRoom(cara, "Cara room");
  await asUser(alice, () => db.query(`select public.block_user($1)`, [bob]));
}, 120_000);
afterAll(async () => {
  await db?.close();
});

describe("migration 22: rooms hosted by a blocked person", () => {
  let columnsBefore: string[];

  it("BEFORE: the gap exists. Alice blocked Bob and still sees his room, and he sees hers", async () => {
    expect(await namesFor(alice)).toEqual(["Alice room", "Bob room", "Cara room"]);
    expect(await namesFor(bob)).toEqual(["Alice room", "Bob room", "Cara room"]);
    columnsBefore = (await asUser(cara, () => db.query(`select * from public.discover_rooms()`))).fields.map((field) => field.name);
  });

  it("AFTER: neither sees the other's room, the total follows, and nobody else's list changes", async () => {
    await db.exec(UP);
    const forAlice = await listFor(alice);
    expect(forAlice.map((row) => row.name)).toEqual(["Alice room", "Cara room"]);
    expect(forAlice.every((row) => Number(row.total_count) === 2)).toBe(true);
    expect(forAlice.map((row) => row.host_display_name)).not.toContain("Bob");
    expect(await namesFor(bob)).toEqual(["Bob room", "Cara room"]);
    expect(await namesFor(cara)).toEqual(["Alice room", "Bob room", "Cara room"]);
  });

  it("returns exactly the same columns as before, and still nothing to a visitor who is not signed in", async () => {
    const after = await asUser(cara, () => db.query(`select * from public.discover_rooms()`));
    expect(after.fields.map((field) => field.name)).toEqual(columnsBefore);
    const anonymous = await asAnon(() => db.query(`select * from public.discover_rooms()`)).then((result) => result.rows, () => []);
    expect(anonymous).toEqual([]);
  });

  it("shows the room again once the block is lifted", async () => {
    await asUser(alice, () => db.query(`select public.unblock_user($1)`, [bob]));
    expect(await namesFor(alice)).toEqual(["Alice room", "Bob room", "Cara room"]);
    await asUser(alice, () => db.query(`select public.block_user($1)`, [bob]));
    expect(await namesFor(alice)).toEqual(["Alice room", "Cara room"]);
  });

  it("can be run twice, and the rollback puts the old behaviour back", async () => {
    await db.exec(UP);
    expect(await namesFor(alice)).toEqual(["Alice room", "Cara room"]);
    await db.exec(DOWN);
    expect(await namesFor(alice)).toEqual(["Alice room", "Bob room", "Cara room"]);
    await db.exec(UP);
    expect(await namesFor(bob)).toEqual(["Bob room", "Cara room"]);
  });
});
