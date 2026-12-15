import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

/** The position of the first match, or a failure that names what is missing. */
function at(source: string, needle: string | RegExp): number {
  const index = typeof needle === "string" ? source.indexOf(needle) : source.search(needle);
  expect(index, `missing: ${String(needle)}`).toBeGreaterThanOrEqual(0);
  return index;
}

describe("deleting an account: the steps happen in the order that keeps people safe", () => {
  const source = read("src/features/account/actions.ts");

  it("checks set-up, the signed-in person and the allowance, then the form, before anything else", () => {
    const order = [
      at(source, "isSupabaseConfigured()"),
      at(source, "await getAuthUser()"),
      at(source, 'takeShared("member_action"'),
      at(source, "parseInput(deleteAccountFormSchema"),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("checks the typed username and the password BEFORE any file is removed, and removes files BEFORE the account", () => {
    const order = [
      at(source, "profile.username.toLowerCase()"),
      at(source, "signInWithPassword"),
      at(source, "removeAccountFiles("),
      at(source, 'rpc("delete_my_account"'),
      at(source, "clearAuthCookies()"),
      at(source, 'redirect("/account-deleted")'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("stops (returns) when the files cannot all be removed, so the account is NOT deleted", () => {
    const afterFiles = source.slice(at(source, "removeAccountFiles("), at(source, 'rpc("delete_my_account"'));
    expect(afterFiles).toMatch(/if \(!files\.ok\)[\s\S]*return errorState/);
  });

  it("takes the person from the verified login, never from the form, and never logs who it was", () => {
    expect(source).not.toMatch(/formData\.get\("(userId|email|id)"\)/);
    expect(source).toMatch(/email: user\.email/);
    const logged = [...source.matchAll(/logEvent\([^)]*\)/g)].map((match) => match[0]).join("\n");
    expect(logged).not.toMatch(/user\.id|email|username|password/i);
  });

  it("uses a client that keeps nothing to check the password, so the real session is untouched until the end", () => {
    expect(source).toContain("persistSession: false");
    expect(source).toContain('verifier.auth.signOut({ scope: "local" })');
  });
});

describe("downloading your data: the same careful order, and nothing cached", () => {
  const source = read("src/app/api/v1/account/export/route.ts");

  it("checks set-up, the same-site request and the signed-in person, then asks the database", () => {
    const order = [at(source, "isSupabaseConfigured()"), at(source, "isSameOriginRequest("), at(source, "getAuthUser()"), at(source, 'rpc("export_my_data")')];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("is a POST only, sends a file, and is never cached", () => {
    expect(source).toContain("export async function POST");
    expect(source).not.toContain("export async function GET");
    expect(source).toContain("attachment; filename=");
    expect(source).toContain('"Cache-Control": "no-store"');
  });

  it("takes no id from the request: the database function reads the signed-in person only", () => {
    expect(source).not.toMatch(/searchParams|formData|request\.json\(|params\./);
    expect(source).toContain('rpc("export_my_data")');
  });
});

describe("what is cleared from the device after deletion", () => {
  it("is what belongs to a person (queue, searches, emoji, settings, sample room) and not the theme or volume", () => {
    const source = read("src/features/account/components/clear-device-data.tsx");
    for (const prefix of ["sonora:queue:", "sonora:recent-searches", "sonora-recent-emoji", "sonora-demo-settings", "sonora-demo-room"]) expect(source, prefix).toContain(`"${prefix}"`);
    expect(source).not.toContain("sonora-theme");
    expect(source).not.toContain("player:volume");
  });
});

describe("no secret key anywhere in the new account and report code", () => {
  it("never touches the Supabase secret key", () => {
    for (const file of ["src/features/account/actions.ts", "src/app/api/v1/account/export/route.ts", "src/features/reports/actions.ts", "src/lib/account/files.ts", "src/lib/account/failures.ts"]) {
      expect(read(file), file).not.toMatch(/SUPABASE_SECRET_KEY|getSupabaseAdminConfig|service_role|secretKey|sb_secret_/);
    }
  });
});
