import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SHELL_MARKER, leftoverControlRoom } from "@/features/admin/components/admin-fresh-start";

/**
 * Next.js keeps pages you have left mounted but hidden. After an administrator signs out, their pages (name, role, member
 * e-mail addresses) would stay in the tab for whoever signs in next. The sign-in page reloads once when it finds a leftover
 * Control Room frame. (The reload itself was checked by hand in a real browser, signing out and back in on one tab.)
 */
const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");

describe("a Control Room left in the tab by the previous person", () => {
  it("is recognised by the frame's marker, and a tab without one is left alone", () => {
    const asked: string[] = [];
    const doc = (found: boolean) => ({
      querySelector: (selector: string) => {
        asked.push(selector);
        return found ? ({} as Element) : null;
      },
    });
    expect(leftoverControlRoom(doc(true))).toBe(true);
    expect(leftoverControlRoom(doc(false))).toBe(false);
    expect(asked).toEqual([`[${SHELL_MARKER}]`, `[${SHELL_MARKER}]`]);
  });

  it("the Control Room's frame carries the marker, and the sign-in page asks for the fresh start", () => {
    expect(SHELL_MARKER).toBe("data-cr-shell");
    expect(read("src/features/admin/components/admin-shell.tsx")).toContain(`${SHELL_MARKER}=""`);
    const page = read("src/app/admin/login/page.tsx");
    expect(page).toContain("<AdminFreshStart />");
    expect(page).toContain("admin-fresh-start");
  });

  it("only the frame of the Control Room carries the marker (nothing else may trigger a reload)", () => {
    const withMarker = ["src/features/admin", "src/app/admin", "src/components", "src/features/auth"]
      .flatMap((dir) => {
        const files: string[] = [];
        const walk = (path: string) => {
          for (const entry of readdirSync(join(process.cwd(), path), { withFileTypes: true })) {
            const next = `${path}/${entry.name}`;
            if (entry.isDirectory()) walk(next);
            else if (/\.(tsx?|css)$/.test(entry.name)) files.push(next);
          }
        };
        walk(dir);
        return files;
      })
      .filter((file) => read(file).includes(`${SHELL_MARKER}=`));
    expect(withMarker).toEqual(["src/features/admin/components/admin-shell.tsx"]);
  });
});
