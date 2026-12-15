/**
 * Joins the migrations into ONE file you can paste into the SQL Editor of the TEST project (Phase 12C), so that
 * setting up the test project is one paste instead of twenty-one.
 *
 *     node scripts/combine-migrations.mjs                writes supabase/.temp/test-project-setup.sql (all of them)
 *     node scripts/combine-migrations.mjs --from 19      only migrations 19 and later (e.g. after a new one is added)
 *
 * It only READS supabase/migrations and WRITES one file under supabase/.temp (which Git ignores). It runs nothing and
 * touches no database. Every migration keeps its own header, and a line before each says which one it is. Run the result
 * on the TEST project only, never on production (production gets one migration at a time, with the checklist in
 * docs/MIGRATION_ROLLBACK.md).
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function combine(files, readFile, from = 1) {
  const chosen = files.map((name, index) => ({ name, number: index + 1 })).filter((file) => file.number >= from);
  const parts = chosen.map(({ name, number }) => `-- ======================= migration ${number}: ${name} =======================\n${readFile(name).trimEnd()}\n`);
  const header = `-- SONORA test-project setup: migrations ${chosen[0]?.number ?? "-"} to ${chosen.at(-1)?.number ?? "-"} (${chosen.length} files), in order.\n-- Paste into the SQL Editor of the TEST project and run. NEVER on production.\n\n`;
  return header + parts.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.cwd();
  const dir = join(root, "supabase/migrations");
  const files = readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
  const fromIndex = process.argv.indexOf("--from");
  const from = fromIndex > -1 ? Number(process.argv[fromIndex + 1]) : 1;
  if (!Number.isInteger(from) || from < 1 || from > files.length) {
    console.error(`--from must be a number from 1 to ${files.length}.`);
    process.exit(2);
  }
  const text = combine(files, (name) => readFileSync(join(dir, name), "utf8"), from);
  mkdirSync(join(root, "supabase/.temp"), { recursive: true });
  const out = join(root, "supabase/.temp/test-project-setup.sql");
  writeFileSync(out, text);
  console.log(`Wrote ${out} (${Math.round(text.length / 1024)} KB, migrations ${from} to ${files.length}). Paste it into the TEST project's SQL Editor.`);
}
