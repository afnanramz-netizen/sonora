/**
 * Tests the REAL friends migration (after profiles) in an embedded Postgres.
 * Proves: the SQL is valid and idempotent; nobody can write the table
 * directly; only the right person can answer or remove a request; duplicate and
 * reverse requests never make a second row; the limits hold; private lists stay
 * private; live messages go only to the two people involved.
 * Does NOT prove anything about a live Supabase project (see harness.ts).
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { MIGRATIONS, createDb, harness } from "./harness";

let db: PGlite;
const { asUser, asAnon, errorCode, errorMessage, signUp, usernameOf } = harness(() => db);

let alice: string;
let bob: string;
let carol: string;

beforeAll(async () => {
  db = await createDb([MIGRATIONS.profiles, MIGRATIONS.friends]);
});
beforeEach(async () => {
  alice = await signUp("Alice Person");
  bob = await signUp("Bob Person");
  carol = await signUp("Carol Person");
});
afterAll(async () => {
  await db.close();
});

interface Listed {
  id: string;
  kind: "friend" | "incoming" | "outgoing";
  user_id: string;
  username: string;
  display_name: string;
}

const list = (userId: string) =>
  asUser(userId, async () => (await db.query<Listed>(`select * from public.list_friendships()`)).rows);

async function request(from: string, to: string): Promise<string> {
  const username = await usernameOf(to);
  return asUser(from, async () => (await db.query<{ send_friend_request: string }>(`select public.send_friend_request($1)`, [username])).rows[0]!.send_friend_request);
}

const respond = (userId: string, id: string, accept: boolean) =>
  asUser(userId, async () => (await db.query<{ respond_friend_request: string }>(`select public.respond_friend_request($1, $2)`, [id, accept])).rows[0]!.respond_friend_request);

const remove = (userId: string, id: string) => asUser(userId, () => db.query(`select public.remove_friendship($1)`, [id]));

async function befriend(a: string, b: string): Promise<string> {
  await request(a, b);
  const incoming = (await list(b)).find((row) => row.user_id === a)!;
  await respond(b, incoming.id, true);
  return incoming.id;
}

describe("migration", () => {
  it("can be run again without errors or duplicate objects (idempotent)", async () => {
    await expect(db.exec(MIGRATIONS.friends)).resolves.toBeDefined();
    const policies = await db.query<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'public' and tablename = 'friendships'`);
    expect(policies.rows[0]?.n).toBe(1);
  });

  it("turns Row Level Security on and gives the anonymous role nothing", async () => {
    const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid = 'public.friendships'::regclass`);
    expect(rls.rows[0]?.relrowsecurity).toBe(true);
    const anon = await db.query<{ ok: boolean }>(`select has_table_privilege('anon', 'public.friendships', 'select') as ok`);
    expect(anon.rows[0]?.ok).toBe(false);
    for (const fn of ["send_friend_request(text)", "respond_friend_request(uuid, boolean)", "remove_friendship(uuid)", "list_friendships()"]) {
      const result = await db.query<{ ok: boolean }>(`select has_function_privilege('anon', 'public.${fn}', 'execute') as ok`);
      expect(result.rows[0]?.ok, fn).toBe(false);
    }
  });

  it("lets nobody write the table directly, not even for themselves", async () => {
    expect(await errorCode(() => asUser(alice, () => db.query(`insert into public.friendships (requester_id, addressee_id, status) values ($1, $2, 'accepted')`, [alice, bob])))).toBe("42501");
    await request(alice, bob);
    expect(await errorCode(() => asUser(bob, () => db.query(`update public.friendships set status = 'accepted' where addressee_id = $1`, [bob])))).toBe("42501");
    expect(await errorCode(() => asUser(alice, () => db.query(`delete from public.friendships where requester_id = $1`, [alice])))).toBe("42501");
  });

  it("keeps the same pair to one row whichever way round, even if a row is forced in", async () => {
    await request(alice, bob);
    expect(await errorCode(() => db.query(`insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [bob, alice]))).toBe("23505");
    expect(await errorCode(() => db.query(`insert into public.friendships (requester_id, addressee_id) values ($1, $1)`, [alice]))).toBe("23514");
  });
});

describe("asking", () => {
  it("makes a pending request that each side sees from its own side, and nobody else sees", async () => {
    expect(await request(alice, bob)).toBe("requested");
    expect(await list(alice)).toMatchObject([{ kind: "outgoing", user_id: bob }]);
    expect(await list(bob)).toMatchObject([{ kind: "incoming", user_id: alice }]);
    expect(await list(carol)).toEqual([]);
  });

  it("matches the username in any case and ignores spaces around it", async () => {
    const username = await usernameOf(bob);
    const result = await asUser(alice, () => db.query<{ send_friend_request: string }>(`select public.send_friend_request($1)`, [`  ${username.toUpperCase()} `]));
    expect(result.rows[0]?.send_friend_request).toBe("requested");
  });

  it("says plainly when there is no such person, or when you ask yourself", async () => {
    expect(await errorMessage(() => asUser(alice, () => db.query(`select public.send_friend_request('nobody_here_123')`)))).toContain("user_not_found");
    expect(await errorMessage(() => asUser(alice, () => db.query(`select public.send_friend_request('')`)))).toContain("user_not_found");
    expect(await errorMessage(() => request(alice, alice))).toContain("cannot_friend_self");
  });

  it("refuses a second request to the same person, and a request to a friend", async () => {
    await request(alice, bob);
    expect(await errorMessage(() => request(alice, bob))).toContain("already_requested");
    const id = (await list(bob))[0]!.id;
    await respond(bob, id, true);
    expect(await errorMessage(() => request(alice, bob))).toContain("already_friends");
    expect(await errorMessage(() => request(bob, alice))).toContain("already_friends");
  });

  it("treats a request back to someone who already asked you as saying yes", async () => {
    await request(alice, bob);
    expect(await request(bob, alice)).toBe("accepted");
    expect((await list(alice)).map((row) => row.kind)).toEqual(["friend"]);
    expect((await list(bob)).map((row) => row.kind)).toEqual(["friend"]);
    const rows = await db.query<{ n: number }>(`select count(*)::int as n from public.friendships where requester_id in ($1, $2) and addressee_id in ($1, $2)`, [alice, bob]);
    expect(rows.rows[0]?.n).toBe(1);
  });

  it("needs a signed-in person", async () => {
    expect(await errorMessage(() => db.query(`select public.send_friend_request('abc')`))).toContain("not_signed_in");
    expect(await errorCode(() => asAnon(() => db.query(`select public.send_friend_request('abc')`)))).toBe("42501");
  });
});

describe("answering and removing", () => {
  it("lets only the person who was asked accept", async () => {
    await request(alice, bob);
    const id = (await list(bob))[0]!.id;
    expect(await errorMessage(() => respond(alice, id, true))).toContain("request_not_found");
    expect(await errorMessage(() => respond(carol, id, true))).toContain("request_not_found");
    expect(await respond(bob, id, true)).toBe("accepted");
    expect((await list(alice)).map((row) => row.kind)).toEqual(["friend"]);
    expect(await errorMessage(() => respond(bob, id, true))).toContain("request_not_found");
  });

  it("deletes a declined request, so either person can ask again later", async () => {
    await request(alice, bob);
    const id = (await list(bob))[0]!.id;
    expect(await respond(bob, id, false)).toBe("declined");
    expect(await list(alice)).toEqual([]);
    expect(await request(bob, alice)).toBe("requested");
  });

  it("lets the asker cancel a pending request, and either friend end a friendship", async () => {
    await request(alice, bob);
    const pending = (await list(alice))[0]!.id;
    await remove(alice, pending);
    expect(await list(bob)).toEqual([]);

    const id = await befriend(alice, carol);
    await remove(carol, id);
    expect(await list(alice)).toEqual([]);
  });

  it("refuses a third person who tries to remove someone else's friendship", async () => {
    const id = await befriend(alice, bob);
    expect(await errorMessage(() => remove(carol, id))).toContain("request_not_found");
    expect(await list(alice)).toHaveLength(1);
  });

  it("returns only what a friends list shows (no bio, interests or email)", async () => {
    await befriend(alice, bob);
    const columns = await asUser(alice, async () => (await db.query(`select * from public.list_friendships()`)).fields.map((field) => field.name));
    expect(columns).toEqual(["id", "kind", "user_id", "username", "display_name", "avatar_path", "created_at"]);
  });

  it("does not let a friend read your full profile through the friendship", async () => {
    await befriend(alice, bob);
    const rows = await asUser(alice, async () => (await db.query(`select * from public.profiles where id = $1`, [bob])).rows);
    expect(rows).toEqual([]);
  });

  it("removes the rows when an account is deleted", async () => {
    await befriend(alice, bob);
    await db.query(`delete from auth.users where id = $1`, [bob]);
    expect(await list(alice)).toEqual([]);
  });
});

describe("limits", () => {
  async function manyPeople(count: number): Promise<string[]> {
    const result = await db.query<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data)
       select 'bulk' || g || '-' || substr(md5(random()::text), 1, 8) || '@example.com', '{"full_name":"Bulk Person"}'::jsonb
       from generate_series(1, $1::int) g returning id`,
      [count],
    );
    return result.rows.map((row) => row.id);
  }

  it("stops at 50 requests waiting for an answer", async () => {
    const people = await manyPeople(51);
    for (const person of people.slice(0, 50)) await request(alice, person);
    expect(await errorMessage(() => request(alice, people[50]!))).toContain("too_many_requests");
  });

  it("stops at 200 friends, for the asker and for the person asked", async () => {
    const people = await manyPeople(200);
    await db.query(`insert into public.friendships (requester_id, addressee_id, status) select $1, id, 'accepted' from unnest($2::uuid[]) as id`, [alice, people]);
    expect(await errorMessage(() => request(alice, bob))).toContain("too_many_friends");
    // Bob asks Alice first (impossible through the app, so insert the pending row directly), then Alice cannot accept either.
    await db.query(`insert into public.friendships (requester_id, addressee_id) values ($1, $2)`, [bob, alice]);
    const id = (await list(alice)).find((row) => row.kind === "incoming")!.id;
    expect(await errorMessage(() => respond(alice, id, true))).toContain("too_many_friends");
  });
});

describe("live updates", () => {
  async function topics() {
    const result = await db.query<{ topic: string; event: string }>(`select topic, event from realtime.sent where table_name = 'friendships' order by id`);
    return result.rows;
  }

  it("tells the two people involved, and nobody else", async () => {
    await db.exec(`delete from realtime.sent`);
    await request(alice, bob);
    const sent = await topics();
    expect(sent.map((message) => message.topic).sort()).toEqual([`user:${alice}`, `user:${bob}`].sort());
    expect(sent.some((message) => message.topic === `user:${carol}`)).toBe(false);
  });

  it("lets a person receive their own channel and no one else's", async () => {
    async function receivable(userId: string, topic: string, extension = "broadcast") {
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
    expect(await receivable(alice, `user:${alice}`)).toBe(true);
    expect(await receivable(alice, `user:${bob}`)).toBe(false);
    expect(await receivable(alice, `user:${alice}:x`)).toBe(false);
    expect(await receivable(alice, "user:not-a-uuid")).toBe(false);
    expect(await receivable(alice, `user:${alice}`, "presence")).toBe(false);
  });
});
