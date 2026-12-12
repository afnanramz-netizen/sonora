import { describe, expect, it } from "vitest";

import {
  THEME_COLORS,
  THEME_LABELS,
  THEME_STORAGE_KEY,
  isThemePreference,
  oppositeTheme,
  parseThemePreference,
  resolveTheme,
  themeInitScript,
} from "@/lib/theme/theme";

describe("theme preference", () => {
  it("accepts only dark, light and system", () => {
    expect(["dark", "light", "system"].every(isThemePreference)).toBe(true);
    expect(["", "DARK", "blue", null, undefined, 3].some(isThemePreference)).toBe(false);
  });

  it("falls back to Arctic Night (dark) for anything unknown", () => {
    expect(parseThemePreference("light")).toBe("light");
    expect(parseThemePreference("system")).toBe("system");
    expect(parseThemePreference("nonsense")).toBe("dark");
    expect(parseThemePreference(null)).toBe("dark");
  });

  it("resolves 'system' from the device setting and leaves explicit choices alone", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("flips between the two themes", () => {
    expect(oppositeTheme("dark")).toBe("light");
    expect(oppositeTheme("light")).toBe("dark");
  });

  it("names both themes the way the brief does", () => {
    expect(THEME_LABELS.dark).toEqual({ name: "Arctic Night", mode: "Dark mode" });
    expect(THEME_LABELS.light).toEqual({ name: "Arctic Pearl", mode: "Light mode" });
    expect(THEME_COLORS.dark).toBe("#080e13");
    expect(THEME_COLORS.light).toBe("#f3f7fa");
  });
});

/**
 * The inline script runs before the page paints, so it must work on its own.
 * Here it is executed against small stand-ins for the browser objects.
 */
function runInitScript(options: { stored: string | null; systemDark: boolean; storageThrows?: boolean }) {
  const meta = { content: "", setAttribute(name: string, value: string) { if (name === "content") this.content = value; } };
  const root = { dataset: {} as Record<string, string> };
  const document = {
    documentElement: root,
    querySelector: (selector: string) => (selector.includes("theme-color") ? meta : null),
  };
  const localStorage = {
    getItem: (key: string) => {
      if (options.storageThrows) throw new Error("blocked");
      return key === THEME_STORAGE_KEY ? options.stored : null;
    },
  };
  const window = { matchMedia: () => ({ matches: options.systemDark }) };
  new Function("document", "localStorage", "window", themeInitScript)(document, localStorage, window);
  return { dataset: root.dataset, themeColor: meta.content };
}

describe("themeInitScript", () => {
  it("uses the saved choice", () => {
    expect(runInitScript({ stored: "light", systemDark: true }).dataset).toEqual({ theme: "light", themePref: "light" });
    expect(runInitScript({ stored: "dark", systemDark: false }).dataset).toEqual({ theme: "dark", themePref: "dark" });
  });

  it("follows the device when the choice is 'system'", () => {
    expect(runInitScript({ stored: "system", systemDark: false }).dataset).toEqual({ theme: "light", themePref: "system" });
    expect(runInitScript({ stored: "system", systemDark: true }).dataset).toEqual({ theme: "dark", themePref: "system" });
  });

  it("defaults to dark when nothing, or something invalid, is stored", () => {
    expect(runInitScript({ stored: null, systemDark: false }).dataset).toEqual({ theme: "dark", themePref: "dark" });
    expect(runInitScript({ stored: "purple", systemDark: false }).dataset).toEqual({ theme: "dark", themePref: "dark" });
  });

  it("still works when storage is blocked", () => {
    expect(runInitScript({ stored: null, systemDark: false, storageThrows: true }).dataset.theme).toBe("dark");
  });

  it("keeps the browser's address-bar colour in step with the theme", () => {
    expect(runInitScript({ stored: "light", systemDark: false }).themeColor).toBe(THEME_COLORS.light);
    expect(runInitScript({ stored: "dark", systemDark: false }).themeColor).toBe(THEME_COLORS.dark);
  });
});
