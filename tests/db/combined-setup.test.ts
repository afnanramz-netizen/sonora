import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { combine } from "../../scripts/combine-migrations.mjs";
import { createDb } from "./harness";

const root = process.cwd();
const dir = join(root, "supabase/migrations");
const files = readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
const read = (name: string) => readFileSync(join(dir, name), "utf8");

describe("the one-paste setup file for the test project", () => {
  const all = combine(files, read);
  const open: { close(): Promise<void> }[] = [];
  afterAll(async () => {
    for (const db of open) await db.close();
  });

  it("holds every migration, in file-name order, each introduced by its number and name", () => {
    let last = -1;
    files.forEach((name, index) => {
      const at = all.indexOf(`-- ======================= migration ${index + 1}: ${name} =======================`);
      expect(at, name).toBeGreaterThan(last);
      last = at;
      expect(all, name).toContain(read(name).trimEnd());
    });
    expect(all.startsWith("-- SONORA test-project setup: migrations 1 to " + files.length)).toBe(true);
    expect(all).toContain("NEVER on production");
  });

  it("builds the same database as running the migrations one by one (every function, table and policy)", async () => {
    const one = await createDb(files.map(read));
    const together = await createDb([all]);
    open.push(one, together);
    const summary = async (db: typeof one) =>
      (await db.query<{ what: string }>(`
        select 'fn ' || n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as what
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')
        union all select 'table ' || tablename from pg_tables where schemaname = 'public'
        union all select 'policy ' || tablename || '/' || policyname from pg_policies where schemaname in ('public', 'storage')
        union all select 'index ' || indexname from pg_indexes where schemaname = 'public'
        order by 1`)).rows.map((row) => row.what);
    const a = await summary(one);
    const b = await summary(together);
    expect(a.length).toBeGreaterThan(300);
    expect(b).toEqual(a);
  }, 180_000);

  it("can start from a later migration, and refuses nonsense", () => {
    const tail = combine(files, read, 19);
    expect(tail.startsWith("-- SONORA test-project setup: migrations 19 to " + files.length)).toBe(true);
    expect(tail).not.toContain("migration 18:");
    const bad = spawnSync(process.execPath, ["scripts/combine-migrations.mjs", "--from", "0"], { cwd: root, encoding: "utf8" });
    expect(bad.status).toBe(2);
  });

  it("only writes under supabase/.temp, which Git ignores, and writes nothing else", () => {
    const run = spawnSync(process.execPath, ["scripts/combine-migrations.mjs"], { cwd: root, encoding: "utf8" });
    expect(run.status).toBe(0);
    const out = join(root, "supabase/.temp/test-project-setup.sql");
    expect(existsSync(out)).toBe(true);
    expect(statSync(out).size).toBeGreaterThan(500_000);
    const ignored = spawnSync("git", ["check-ignore", "-q", "supabase/.temp/test-project-setup.sql"], { cwd: root });
    expect(ignored.status).toBe(0);
  });
});
