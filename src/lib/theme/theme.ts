/**
 * Theme rules shared by the server layout (inline script) and the client
 * provider. Pure functions only, so they are unit tested.
 *
 * Two themes: "dark" = Arctic Night (the default), "light" = Arctic Pearl.
 * A visitor may also choose "system", which follows the device setting.
 */

export const THEME_STORAGE_KEY = "sonora-theme";

export const THEME_PREFERENCES = ["dark", "light", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "dark" | "light";

/** Browser chrome colour (mobile address bar) for each theme. */
export const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: "#080e13",
  light: "#f3f7fa",
};

export const THEME_LABELS: Record<ResolvedTheme, { name: string; mode: string }> = {
  dark: { name: "Arctic Night", mode: "Dark mode" },
  light: { name: "Arctic Pearl", mode: "Light mode" },
};

export function isThemePreference(value: unknown): value is ThemePreference {
  return (
    typeof value === "string" &&
    (THEME_PREFERENCES as readonly string[]).includes(value)
  );
}

/** Anything unreadable falls back to the brand default, dark. */
export function parseThemePreference(raw: unknown): ThemePreference {
  return isThemePreference(raw) ? raw : "dark";
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

/** The other theme, for the quick toggle button. */
export function oppositeTheme(theme: ResolvedTheme): ResolvedTheme {
  return theme === "dark" ? "light" : "dark";
}

/**
 * Runs in <head> before the first paint, so a returning visitor never sees a
 * flash of the wrong theme. It must stay tiny, dependency-free and must never
 * throw (storage can be blocked). It mirrors resolveTheme() above.
 */
export const themeInitScript = `(function(){try{var k=${JSON.stringify(
  THEME_STORAGE_KEY,
)};var p=null;try{p=localStorage.getItem(k)}catch(e){}if(p!=="dark"&&p!=="light"&&p!=="system")p="dark";var d=p==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches:p==="dark";var t=d?"dark":"light";var r=document.documentElement;r.dataset.theme=t;r.dataset.themePref=p;var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",t==="dark"?${JSON.stringify(
  THEME_COLORS.dark,
)}:${JSON.stringify(THEME_COLORS.light)})}catch(e){}})();`;
