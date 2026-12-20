/**
 * The cross-user attack test (Phase 11A).
 *
 * Runs the REAL, complete database (all migrations, in order) in an embedded
 * Postgres. One person (the victim) owns private things with secret words in
 * them: a private room and its chat, a private conversation, a private playlist,
 * a file in a private chat, notifications, a profile that is private. A second
 * person (the attacker, signed in, not a friend, not a member of anything) then
 * calls EVERY function a signed-in person is allowed to call, with the victim's
 * private ids in every id position, and with search words aimed at the secrets.
 *
 * It fails if:
 *   - any answer contains a secret word, or
 *   - any row that existed before is changed or removed afterwards, or
 *   - a function answers questions about OTHER people's membership.
 * It also pins who may call what, and who holds table rights, so a future
 * migration cannot silently widen either.
 *
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb, harness } from "./harness";

const MIGRATION_DIR = join(process.cwd(), "supabase/migrations");
const FILES = readdirSync(MIGRATION_DIR).filter((f) => f.endsWith(".sql")).sort();

let db: PGlite;
const { asUser, asAnon, errorCode, signUp } = harness(() => db);

const TAG = Math.random().toString(16).slice(2, 8);
const SECRETS = {
  bio: `SECRET-BIO-${TAG}`,
  genre: `secret-genre-${TAG}`,
  room: `SECRET-ROOM-${TAG}`,
  roomDesc: `SECRET-ROOMDESC-${TAG}`,
  roomMsg: `SECRET-ROOMMSG-${TAG}`,
  dm: `SECRET-DM-${TAG}`,
  playlist: `SECRET-PL-${TAG}`,
  playlistDesc: `SECRET-PLDESC-${TAG}`,
  file: `SECRET-FILE-${TAG}`,
  notification: `SECRET-NOTIF-${TAG}`,
} as const;
const SECRET_WORDS = Object.values(SECRETS);

const EXPECTED_BROWSER_RIGHTS: string[] = [
  "admin_roles:SELECT",
  "friendships:SELECT",
  "playlist_tracks:SELECT",
  "playlists:DELETE",
  "playlists:SELECT",
  "profiles:SELECT",
  "room_events:SELECT",
  "room_invitations:SELECT",
  "room_invites:SELECT",
  "room_members:DELETE",
  "room_members:SELECT",
  "room_playback_state:SELECT",
  "room_queue_items:DELETE",
  "room_queue_items:SELECT",
  "rooms:DELETE",
  "rooms:SELECT",
  "user_followed_artists:DELETE",
  "user_followed_artists:SELECT",
  "user_liked_tracks:DELETE",
  "user_liked_tracks:SELECT",
  "user_recently_played:DELETE",
  "user_recently_played:SELECT",
  "user_saved_albums:DELETE",
  "user_saved_albums:SELECT",
  "playlists:INSERT(description,name,owner_id,visibility)",
  "playlists:UPDATE(description,name,visibility)",
  "profiles:INSERT(avatar_path,bio,display_name,favorite_genres,id,listening_interests,username)",
  "profiles:UPDATE(avatar_path,bio,cover_path,display_name,favorite_genres,listening_interests,username)",
  "room_playback_state:UPDATE(anchor_server_time_ms,position_ms,provider_item_id,queue_item_id,repeat_mode,revision,status,updated_by)",
  "room_queue_items:INSERT(added_by,label,provider,provider_item_id,room_id)",
  "rooms:INSERT(category,description,host_id,invite_policy,is_private,links_enabled,max_members,mods_can_remove,music_source,name,tags)",
  "rooms:UPDATE(category,cover_path,description,invite_policy,is_private,links_enabled,max_members,mods_can_remove,name,tags)",
  "user_followed_artists:INSERT(provider,provider_artist_id,user_id)",
  "user_liked_tracks:INSERT(provider,provider_track_id,user_id)",
  "user_saved_albums:INSERT(provider,provider_album_id,user_id)",
];

let vic: string;
let fred: string;
let gus: string;
let eve: string;
type IdKey = "vic" | "fred" | "gus" | "room" | "roomMsg" | "conv" | "dm" | "attachment" | "playlist" | "playlistTrack" | "event" | "notification" | "friendship";
const ids = {} as Record<IdKey, string>;

type Fn = { name: string; names: string[]; types: string[] };

async function plant() {
  vic = await signUp("Victor Private");
  fred = await signUp("Fred Friend");
  gus = await signUp("Gus Other");
  eve = await signUp("Eve Attacker");
  ids.vic = vic;
  ids.fred = fred;
  ids.gus = gus;

  await db.query(`update public.profiles set bio = $2, favorite_genres = $3::text[] where id = $1`, [vic, SECRETS.bio, [SECRETS.genre]]);

  const room = await db.query<{ id: string }>(
    `insert into public.rooms (host_id, name, description, category, is_private, music_source) values ($1, $2, $3, 'Music', true, 'youtube') returning id`,
    [vic, SECRETS.room, SECRETS.roomDesc],
  );
  ids.room = room.rows[0]!.id;
  await db.query(`insert into public.room_members (room_id, user_id, role) values ($1, $2, 'member') on conflict do nothing`, [ids.room, fred]);

  await db.query(`insert into public.friendships (requester_id, addressee_id, status, responded_at) values ($1, $2, 'accepted', now())`, [vic, fred]);
  ids.friendship = (await db.query<{ id: string }>(`select id from public.friendships where requester_id = $1`, [vic])).rows[0]!.id;

  await asUser(vic, () => db.query(`select public.send_room_message($1, $2)`, [ids.room, SECRETS.roomMsg]));
  ids.roomMsg = (await db.query<{ id: string }>(`select id from public.messages where room_id = $1 limit 1`, [ids.room])).rows[0]!.id;

  ids.conv = (await asUser(vic, () => db.query<{ id: string }>(`select public.get_or_create_conversation($1) as id`, [fred]))).rows[0]!.id;
  await asUser(vic, () => db.query(`select public.send_direct_message($1, $2)`, [ids.conv, SECRETS.dm]));
  ids.dm = (await db.query<{ id: string }>(`select id from public.messages where conversation_id = $1 limit 1`, [ids.conv])).rows[0]!.id;

  ids.attachment = (
    await db.query<{ id: string }>(
      `insert into public.message_attachments (uploader_id, room_id, storage_path, file_name, mime_type, size_bytes, status) values ($1, $2, $3, $4, 'image/png', 100, 'pending') returning id`,
      [vic, ids.room, `room/${ids.room}/${vic}/${crypto.randomUUID()}.png`, `${SECRETS.file}.png`],
    )
  ).rows[0]!.id;

  ids.playlist = (
    await db.query<{ id: string }>(`insert into public.playlists (owner_id, name, description, visibility) values ($1, $2, $3, 'private') returning id`, [vic, SECRETS.playlist, SECRETS.playlistDesc])
  ).rows[0]!.id;
  ids.playlistTrack = (
    await db.query<{ id: string }>(`insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position) values ($1, 'youtube', 'dQw4w9WgXcQ', 1) returning id`, [ids.playlist])
  ).rows[0]!.id;

  await db.query(`select public.notify_user($1, 'achievement', 'a:secret', null, null, null, null, 'first_listen', $2)`, [vic, SECRETS.notification]);
  ids.notification = (await db.query<{ id: string }>(`select id from public.notifications where user_id = $1 limit 1`, [vic])).rows[0]!.id;
  await db.query(`insert into public.user_achievements (user_id, code) values ($1, 'first_listen') on conflict do nothing`, [vic]);
  const event = await db.query<{ id: string }>(`select id from public.activity_events where actor_id = $1 limit 1`, [vic]);
  if (event.rows[0]) ids.event = event.rows[0].id;

  await db.query(`insert into public.user_blocks (blocker_id, blocked_id) values ($1, $2)`, [vic, gus]);
}

/** Every function a signed-in person may call, from the database's own records. */
async function callableFunctions(role: "authenticated" | "anon"): Promise<Fn[]> {
  const result = await db.query<{ name: string; names: string[] | null; types: string[] }>(
    `select p.proname as name,
            coalesce(p.proargnames, '{}') as names,
            coalesce((select array_agg(format_type(t, null)) from unnest(p.proargtypes::oid[]) as t), '{}') as types
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
        and has_function_privilege('${role}', p.oid, 'execute')
      order by p.proname, p.oid`,
  );
  return result.rows.map((row) => ({ name: row.name, names: row.names ?? [], types: row.types }));
}

/** Which of the victim's private ids make sense for a parameter with this name. */
function poolFor(name: string): string[] {
  const n = name.toLowerCase();
  const pick = (...keys: IdKey[]) => keys.map((k) => ids[k]).filter((v): v is string => Boolean(v));
  if (/room/.test(n)) return pick("room");
  if (/conv/.test(n)) return pick("conv");
  if (/attach/.test(n)) return pick("attachment");
  if (/message|reply|pin/.test(n)) return pick("roomMsg", "dm");
  if (/track/.test(n)) return pick("playlistTrack");
  if (/playlist/.test(n)) return pick("playlist");
  if (/event/.test(n)) return pick("event");
  if (/notif/.test(n)) return pick("notification");
  if (/user|other|viewer|person|member|target|actor|host/.test(n)) return pick("vic", "fred");
  return pick("room", "conv", "attachment", "roomMsg", "dm", "playlist", "playlistTrack", "event", "notification", "friendship", "vic", "fred");
}

function valueFor(type: string, text: string) {
  switch (type) {
    case "text":
    case "character varying":
      return text;
    case "integer":
    case "bigint":
    case "smallint":
      return 20;
    case "boolean":
      return true;
    case "uuid[]":
      return `{${[ids.attachment, ids.roomMsg].join(",")}}`;
    case "text[]":
      return "{}";
    case "jsonb":
    case "json":
      return "{}";
    case "timestamp with time zone":
    case "date":
      return null;
    default:
      return null;
  }
}

/** The set of calls to try for one function: every victim id in every id position, and the secret-hunting words. */
function callsFor(fn: Fn): unknown[][] {
  const uuidIdx = fn.types.map((t, i) => (t === "uuid" ? i : -1)).filter((i) => i >= 0);
  const textIdx = fn.types.map((t, i) => (t === "text" ? i : -1)).filter((i) => i >= 0);
  const calls: unknown[][] = [];
  const base = (text: string, overrides: Map<number, string>) =>
    fn.types.map((type, i) => {
      if (type === "uuid") return overrides.get(i) ?? poolFor(fn.names[i] ?? "")[0] ?? crypto.randomUUID();
      return valueFor(type, text);
    });
  for (const i of uuidIdx) {
    for (const candidate of poolFor(fn.names[i] ?? "")) calls.push(base("x", new Map([[i, candidate]])));
    // The same victim id everywhere, and the victim's own user id everywhere.
    for (const candidate of Object.values(ids)) calls.push(base("x", new Map(uuidIdx.map((j) => [j, candidate] as [number, string]))));
  }
  for (const word of ["SECRET", "%", TAG]) {
    calls.push(base(word, new Map()));
    for (const i of textIdx) void i;
  }
  if (calls.length === 0) calls.push(base("x", new Map()));
  return calls;
}

/** Rows that mention the victim or anything the victim owns, in the tables that hold private things. */
const PRIVATE_TABLES = [
  "profiles",
  "rooms",
  "room_members",
  "room_invites",
  "room_invitations",
  "room_invite_links",
  "room_queue_items",
  "room_playback_state",
  "messages",
  "message_attachments",
  "message_reactions",
  "message_mentions",
  "conversations",
  "conversation_participants",
  "playlists",
  "playlist_tracks",
  "user_liked_tracks",
  "user_recently_played",
  "user_saved_albums",
  "user_followed_artists",
  "friendships",
  "user_privacy",
  "user_blocks",
  "user_follows",
  "user_achievements",
  "activity_events",
  "activity_reactions",
  "voice_sessions",
  "screen_shares",
] as const;

async function snapshot(): Promise<Set<string>> {
  const patterns = [`%${vic}%`, `%${ids.room}%`, `%${ids.conv}%`, `%SECRET-%`, `%${TAG}%`];
  const out = new Set<string>();
  for (const table of PRIVATE_TABLES) {
    const exists = await db.query(`select to_regclass('public.${table}') as t`);
    if (!(exists.rows[0] as { t: string | null }).t) continue;
    // Rows that name the attacker are the attacker's own doing (her own blocks, follows, requests): not the victim's.
    const rows = await db.query<{ h: string }>(`select md5(t::text) as h from public.${table} t where t::text like any ($1::text[]) and t::text not like $2`, [patterns, `%${eve}%`]);
    for (const row of rows.rows) out.add(`${table}:${row.h}`);
  }
  return out;
}

beforeAll(async () => {
  db = await createDb(FILES.map((f) => readFileSync(join(MIGRATION_DIR, f), "utf8")));
  await plant();
}, 120_000);
afterAll(async () => {
  await db.close();
});

describe("the whole database, all migrations in order", () => {
  it("applies every migration file", () => {
    expect(FILES.length).toBeGreaterThanOrEqual(18);
  });

  it("gives signed-out visitors no function and no table rights at all", async () => {
    expect((await callableFunctions("anon")).map((f) => f.name)).toEqual([]);
    const rights = await db.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'`,
    );
    expect(rights.rows).toEqual([]);
  });

  it("keeps the signed-in table rights to a short, reviewed list", async () => {
    const tables = await db.query<{ table_name: string; privilege_type: string }>(
      `select distinct table_name, privilege_type from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public' order by 1, 2`,
    );
    const columns = await db.query<{ table_name: string; privilege_type: string; cols: string }>(
      `select table_name, privilege_type, string_agg(column_name, ',' order by column_name) as cols
         from information_schema.column_privileges
        where grantee = 'authenticated' and table_schema = 'public' and privilege_type in ('INSERT', 'UPDATE')
        group by 1, 2 order by 1, 2`,
    );
    const list = [...tables.rows.map((r) => `${r.table_name}:${r.privilege_type}`), ...columns.rows.map((r) => `${r.table_name}:${r.privilege_type}(${r.cols})`)];
    // Every browser right on a table, on purpose. A new line here needs a reason in docs/SECURITY_PLAN.md.
    expect(list).toEqual(EXPECTED_BROWSER_RIGHTS);
  });

  it("has Row Level Security on every table", async () => {
    const result = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1`,
    );
    expect(result.rows.map((r) => r.relname)).toEqual([]);
  });

  it("makes every SECURITY DEFINER function pin its search path", async () => {
    const result = await db.query<{ proname: string }>(
      `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'private') and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%') order by 1`,
    );
    expect(result.rows.map((r) => r.proname)).toEqual([]);
  });
});

describe("an attacker who is signed in but is nobody to the victim", () => {
  it("learns no secret word from any function, with any of the victim's ids", async () => {
    const functions = await callableFunctions("authenticated");
    expect(functions.length).toBeGreaterThan(100);
    const leaks: string[] = [];
    let calls = 0;
    for (const fn of functions) {
      for (const args of callsFor(fn)) {
        calls += 1;
        const placeholders = args.map((_, i) => `$${i + 1}::${fn.types[i]}`).join(", ");
        try {
          const result = await asUser(eve, () => db.query(`select public.${fn.name}(${placeholders}) as r`, args));
          const text = JSON.stringify(result.rows);
          for (const word of SECRET_WORDS) if (text.includes(word)) leaks.push(`${fn.name}(${fn.names.join(", ")}) leaked ${word}`);
        } catch {
          // Refused or failed: that is the safe outcome.
        }
      }
      await db.query(`delete from public.chat_budget`);
    }
    expect(calls).toBeGreaterThan(500);
    expect([...new Set(leaks)]).toEqual([]);
  }, 300_000);

  it("changes or removes nothing the victim owns", async () => {
    const before = await snapshot();
    expect(before.size).toBeGreaterThan(10);
    const functions = await callableFunctions("authenticated");
    for (const fn of functions) {
      for (const args of callsFor(fn)) {
        const placeholders = args.map((_, i) => `$${i + 1}::${fn.types[i]}`).join(", ");
        try {
          await asUser(eve, () => db.query(`select public.${fn.name}(${placeholders})`, args));
        } catch {
          // Refused: fine.
        }
      }
      await db.query(`delete from public.chat_budget`);
    }
    const after = await snapshot();
    const lost = [...before].filter((row) => !after.has(row));
    expect(lost).toEqual([]);
  }, 300_000);

  it("cannot call the membership helpers at all (they answer only for the database's own policies)", async () => {
    const calls = [
      ["is_room_member", [ids.room, vic]],
      ["is_room_manager", [ids.room, vic]],
      ["room_role", [ids.room, vic]],
      ["is_conversation_participant", [ids.conv, vic]],
      ["can_invite_to_room", [ids.room, fred]],
      ["is_room_host_text", [ids.room, vic]],
    ] as const;
    for (const [name, args] of calls) {
      const code = await asUser(eve, () => errorCode(() => db.query(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")})`, [...args])));
      expect(code, name).toBe("42501");
    }
    for (const name of ["can_read_chat_object", "can_remove_chat_object", "can_upload_chat_object", "chat_object_in_scope"]) {
      const code = await asUser(eve, () => errorCode(() => db.query(`select public.${name}($1, $2)`, [`room/${ids.room}/${vic}/x.png`, vic])));
      expect(code, name).toBe("42501");
    }
  });

  it("keeps the private copies out of signed-out reach", async () => {
    expect(await asAnon(() => errorCode(() => db.query(`select private.is_room_member($1, $2)`, [ids.room, vic])))).toBe("42501");
  });

  it("still lets the right people through the policies that use the helpers", async () => {
    const count = (user: string, table: string, where: string, value: string) =>
      asUser(user, async () => (await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${where} = $1`, [value])).rows[0]!.n);
    // The host and the member see the private room; the attacker does not.
    expect(await count(vic, "rooms", "id", ids.room)).toBe(1);
    expect(await count(fred, "rooms", "id", ids.room)).toBe(1);
    expect(await count(eve, "rooms", "id", ids.room)).toBe(0);
    expect(await count(vic, "room_members", "room_id", ids.room)).toBeGreaterThanOrEqual(2);
    expect(await count(eve, "room_members", "room_id", ids.room)).toBe(0);
    // The owner sees her private playlist; the attacker does not.
    expect(await count(vic, "playlists", "id", ids.playlist)).toBe(1);
    expect(await count(eve, "playlists", "id", ids.playlist)).toBe(0);
  });

  it("is refused by the direct table rights too", async () => {
    for (const table of ["messages", "rooms", "conversations", "playlists", "notifications"]) {
      const code = await asUser(eve, () => errorCode(() => db.query(`select count(*) from public.${table} where false`)));
      // rooms and playlists have row rules (a select is allowed but returns nothing private); the rest refuse outright.
      if (table === "rooms" || table === "playlists") {
        const rows = await asUser(eve, async () => (await db.query<{ t: string }>(`select t::text from public.${table} t`)).rows.map((r) => r.t).join("|"));
        for (const word of SECRET_WORDS) expect(rows).not.toContain(word);
      } else {
        expect(code, table).toBe("42501");
      }
    }
    expect(await asAnon(() => errorCode(() => db.query(`select * from public.rooms`)))).toBe("42501");
  });
});
