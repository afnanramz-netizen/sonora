/**
 * Rehearses the two rollback scripts in supabase/rollbacks/ (docs/MIGRATION_ROLLBACK.md).
 *
 * Method, for each migration N that has a rollback: build the database from migrations 1 to N-1 and
 * RECORD it (every function with its full text and who may run it, every index, every policy with its
 * rule text, the schemas); apply migration N and record again (it must differ, or the rehearsal
 * proves nothing); apply the rollback and record a third time. The third record must be identical to
 * the first. Then the rollback is run twice (safe to repeat) and the migration is applied again (the
 * round trip must give the same database as applying it once).
 *
 * This proves the SQL is right in an embedded Postgres. It does NOT prove Supabase accepts it, and it
 * says nothing about migrations 1 to 18, which have notes only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";

import { createDb } from "./harness";

const MIGRATIONS = join(process.cwd(), "supabase/migrations");
const ROLLBACKS = join(process.cwd(), "supabase/rollbacks");
const FILES = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql")).sort();
const sql = (dir: string, file: string) => readFileSync(join(dir, file), "utf8");

interface Record_ {
  functions: Record<string, { text: string; mayRun: string[] }>;
  indexes: Record<string, string>;
  policies: Record<string, string>;
  schemas: string[];
}

/** Everything a migration of ours can change, as plain data. */
async function record(db: PGlite): Promise<Record_> {
  const functions = await db.query<{ signature: string; text: string; may_run: string[] }>(`
    select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
           pg_get_functiondef(p.oid) as text,
           coalesce((
             select array_agg(distinct coalesce(r.rolname, 'PUBLIC') order by coalesce(r.rolname, 'PUBLIC'))
               from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
               left join pg_roles r on r.oid = a.grantee
              where a.privilege_type = 'EXECUTE'
           ), '{}') as may_run
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and p.prokind = 'f'
  `);
  const indexes = await db.query<{ name: string; definition: string }>(`select schemaname || '.' || indexname as name, indexdef as definition from pg_indexes where schemaname = 'public'`);
  const policies = await db.query<{ name: string; rule: string }>(`
    select schemaname || '.' || tablename || ' / ' || policyname as name,
           cmd || ' for ' || roles::text || ' using (' || coalesce(qual, '') || ') check (' || coalesce(with_check, '') || ')' as rule
      from pg_policies where schemaname in ('public', 'storage', 'realtime')
  `);
  const schemas = await db.query<{ nspname: string }>(`select nspname from pg_namespace where nspname in ('public', 'private') order by 1`);
  return {
    functions: Object.fromEntries(functions.rows.map((row) => [row.signature, { text: row.text, mayRun: row.may_run }])),
    indexes: Object.fromEntries(indexes.rows.map((row) => [row.name, row.definition])),
    policies: Object.fromEntries(policies.rows.map((row) => [row.name, row.rule])),
    schemas: schemas.rows.map((row) => row.nspname),
  };
}

/** What differs between two records, as short lines (for a readable failure and for "it must differ"). */
function difference(a: Record_, b: Record_): string[] {
  const out: string[] = [];
  const keys = (x: object, y: object) => [...new Set([...Object.keys(x), ...Object.keys(y)])].sort();
  for (const key of keys(a.functions, b.functions)) {
    const left = a.functions[key];
    const right = b.functions[key];
    if (!left) out.push(`function added: ${key}`);
    else if (!right) out.push(`function removed: ${key}`);
    else if (left.text !== right.text) out.push(`function text changed: ${key}`);
    else if (left.mayRun.join() !== right.mayRun.join()) out.push(`who may run changed: ${key} (${left.mayRun.join("+")} to ${right.mayRun.join("+")})`);
  }
  for (const key of keys(a.indexes, b.indexes)) {
    if (a.indexes[key] !== b.indexes[key]) out.push(`index ${a.indexes[key] === undefined ? "added" : b.indexes[key] === undefined ? "removed" : "changed"}: ${key}`);
  }
  for (const key of keys(a.policies, b.policies)) {
    if (a.policies[key] !== b.policies[key]) out.push(`policy ${a.policies[key] === undefined ? "added" : b.policies[key] === undefined ? "removed" : "changed"}: ${key}`);
  }
  if (a.schemas.join() !== b.schemas.join()) out.push(`schemas: ${a.schemas.join("+")} to ${b.schemas.join("+")}`);
  return out;
}

const cases = [
  { migration: "20261214310000_security_hardening.sql", rollback: "20261214310000_security_hardening.down.sql", number: 19 },
  { migration: "20261214320000_query_performance.sql", rollback: "20261214320000_query_performance.down.sql", number: 20 },
  { migration: "20261215100000_account_trust.sql", rollback: "20261215100000_account_trust.down.sql", number: 21 },
  { migration: "20261216100000_discover_block_filter.sql", rollback: "20261216100000_discover_block_filter.down.sql", number: 22 },
  { migration: "20261220100000_members_control_playback.sql", rollback: "20261220100000_members_control_playback.down.sql", number: 23 },
  { migration: "20261221100000_admin_foundation.sql", rollback: "20261221100000_admin_foundation.down.sql", number: 24 },
  { migration: "20261222100000_admin_overview.sql", rollback: "20261222100000_admin_overview.down.sql", number: 25 },
  { migration: "20261223100000_user_management.sql", rollback: "20261223100000_user_management.down.sql", number: 26 },
];

const open: PGlite[] = [];
afterAll(async () => {
  for (const db of open) await db.close();
});

describe("rollback scripts exist for exactly the migrations that claim one", () => {
  it("has a script next to no migration but the eight rehearsed here, and each is named after its migration", () => {
    const scripts = readdirSync(ROLLBACKS).filter((file) => file.endsWith(".down.sql")).sort();
    expect(scripts).toEqual(cases.map((c) => c.rollback));
    for (const c of cases) expect(FILES).toContain(c.migration);
  });
});

for (const c of cases) {
  describe(`rollback of migration ${c.number} (${c.migration})`, () => {
    const before = FILES.slice(0, FILES.indexOf(c.migration));
    let db: PGlite;
    let recordBefore: Record_;
    let recordAfter: Record_;

    it("undoes the migration exactly: every function, index, policy, right and schema is as it was", async () => {
      db = await createDb(before.map((file) => sql(MIGRATIONS, file)));
      open.push(db);
      recordBefore = await record(db);
      expect(before).toHaveLength(c.number - 1);

      await db.exec(sql(MIGRATIONS, c.migration));
      recordAfter = await record(db);
      expect(difference(recordBefore, recordAfter).length, "the migration must change something, or this rehearsal proves nothing").toBeGreaterThan(0);

      await db.exec(sql(ROLLBACKS, c.rollback));
      const rolledBack = await record(db);
      expect(difference(recordBefore, rolledBack)).toEqual([]);
      expect(rolledBack).toEqual(recordBefore);
    }, 120_000);

    it("can be run a second time without harm", async () => {
      await db.exec(sql(ROLLBACKS, c.rollback));
      expect(difference(recordBefore, await record(db))).toEqual([]);
    }, 60_000);

    it("round trip: migrating again gives the same database as migrating once", async () => {
      await db.exec(sql(MIGRATIONS, c.migration));
      expect(difference(recordAfter, await record(db))).toEqual([]);
    }, 60_000);
  });
}

describe("what each rehearsal records is meaningful (a record that cannot see a change proves nothing)", () => {
  it("migration 19 is visible as: a new schema, new functions, closed rights and 31 rewritten policies", async () => {
    const db = await createDb(FILES.slice(0, 18).map((file) => sql(MIGRATIONS, file)));
    open.push(db);
    const a = await record(db);
    await db.exec(sql(MIGRATIONS, cases[0]!.migration));
    const lines = difference(a, await record(db));
    expect(lines).toContain("schemas: public to private+public");
    expect(lines.filter((line) => line.startsWith("function added: private.")).length).toBe(10);
    expect(lines).toContain("function added: public.api_take(p_bucket text)");
    expect(lines.filter((line) => line.startsWith("who may run changed: public.")).length).toBe(10);
    expect(lines.filter((line) => line.startsWith("policy changed:")).length).toBe(31);
  }, 120_000);

  it("migration 20 is visible as: four functions rewritten, three indexes added, one removed", async () => {
    const db = await createDb(FILES.slice(0, 19).map((file) => sql(MIGRATIONS, file)));
    open.push(db);
    const a = await record(db);
    await db.exec(sql(MIGRATIONS, cases[1]!.migration));
    const lines = difference(a, await record(db));
    expect(lines.filter((line) => line.startsWith("function text changed:")).map((line) => line.replace(/\(.*/, "")).sort()).toEqual([
      "function text changed: public.discover_people",
      "function text changed: public.discover_rooms",
      "function text changed: public.get_chat_summary",
      "function text changed: public.search_messages",
    ]);
    expect(lines.filter((line) => line.startsWith("index added:"))).toHaveLength(3);
    expect(lines.filter((line) => line.startsWith("index removed:"))).toEqual(["index removed: public.activity_events_actor_idx"]);
  }, 120_000);

  it("migration 21 is visible as: five functions added, the eight indexes of two new tables, and no policy or right changed", async () => {
    const db = await createDb(FILES.slice(0, 20).map((file) => sql(MIGRATIONS, file)));
    open.push(db);
    const a = await record(db);
    await db.exec(sql(MIGRATIONS, cases[2]!.migration));
    const lines = difference(a, await record(db));
    expect(lines.filter((line) => line.startsWith("function added:")).map((line) => line.replace(/\(.*/, "")).sort()).toEqual([
      "function added: public.delete_my_account",
      "function added: public.export_my_data",
      "function added: public.my_storage_objects",
      "function added: public.report_message",
      "function added: public.report_user",
    ]);
    expect(lines.filter((line) => line.startsWith("index added:"))).toHaveLength(8);
    expect(lines.filter((line) => line.startsWith("policy ") || line.startsWith("who may run changed"))).toEqual([]);
  }, 120_000);
});
