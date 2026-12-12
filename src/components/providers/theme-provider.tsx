"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  THEME_COLORS,
  THEME_STORAGE_KEY,
  oppositeTheme,
  parseThemePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme/theme";

/**
 * The page's theme lives on <html data-theme data-theme-pref>, set before first
 * paint by the inline script in the root layout. This provider reads and
 * changes those attributes, so there is one source of truth and no flash.
 */

interface ThemeContextValue {
  /** What the visitor chose: dark, light or system. */
  preference: ThemePreference;
  /** What is actually showing right now. */
  theme: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
  /** Flip between dark and light (leaves "system" mode). */
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", listener);
    window.removeEventListener("storage", onStorage);
  };
}

const getPreference = (): ThemePreference =>
  parseThemePreference(document.documentElement.dataset.themePref);

const getResolved = (): ResolvedTheme =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

/** Writes the theme to the page. Returns nothing; callers notify listeners. */
function applyTheme(preference: ThemePreference, animate: boolean) {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = resolveTheme(preference, systemDark);
  const root = document.documentElement;

  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  if (animate && !reduceMotion && root.dataset.theme !== resolved) {
    root.classList.add("theme-switching");
    window.setTimeout(() => root.classList.remove("theme-switching"), 520);
  }

  root.dataset.theme = resolved;
  root.dataset.themePref = preference;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLORS[resolved]);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const preference = useSyncExternalStore(subscribe, getPreference, () => "dark" as const);
  const theme = useSyncExternalStore(subscribe, getResolved, () => "dark" as const);

  // Follow the device setting while in "system" mode.
  useEffect(() => {
    if (preference !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      applyTheme("system", true);
      listeners.forEach((listener) => listener());
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // storage blocked: the choice still applies until the page closes
    }
    applyTheme(next, true);
    listeners.forEach((listener) => listener());
  }, []);

  const toggleTheme = useCallback(() => {
    setPreference(oppositeTheme(getResolved()));
  }, [setPreference]);

  const value = useMemo(
    () => ({ preference, theme, setPreference, toggleTheme }),
    [preference, theme, setPreference, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside <ThemeProvider>.");
  return context;
}
