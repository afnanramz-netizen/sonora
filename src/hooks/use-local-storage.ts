"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * A small piece of state kept in localStorage. Used only for demo preferences
 * (settings toggles, the demo profile, the demo room you create). Nothing that
 * is saved here leaves the browser.
 *
 * It is built on useSyncExternalStore so the server render and the first
 * client render both use `fallback`, and the stored value appears afterwards
 * without a hydration mismatch.
 */

type Listener = () => void;

const listeners = new Map<string, Set<Listener>>();
const cache = new Map<string, { raw: string | null; value: unknown }>();

function emit(key: string) {
  listeners.get(key)?.forEach((listener) => listener());
}

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // storage blocked (private mode, policy)
  }
}

export function useLocalStorageState<T>(
  key: string,
  fallback: T,
  isValid: (value: unknown) => value is T,
): [T, (next: T | ((previous: T) => T)) => void] {
  const subscribe = useCallback(
    (listener: Listener) => {
      let set = listeners.get(key);
      if (!set) {
        set = new Set();
        listeners.set(key, set);
      }
      set.add(listener);

      const onStorage = (event: StorageEvent) => {
        if (event.key === key || event.key === null) listener();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        set.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
    [key],
  );

  const getSnapshot = useCallback((): T => {
    const raw = readRaw(key);
    const cached = cache.get(key);
    if (cached && cached.raw === raw) return cached.value as T;

    let value: T = fallback;
    if (raw !== null) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (isValid(parsed)) value = parsed;
      } catch {
        // corrupt value: use the fallback
      }
    }
    cache.set(key, { raw, value });
    return value;
  }, [key, fallback, isValid]);

  const value = useSyncExternalStore(subscribe, getSnapshot, () => fallback);

  const setValue = useCallback(
    (next: T | ((previous: T) => T)) => {
      const previous = getSnapshot();
      const resolved =
        typeof next === "function" ? (next as (p: T) => T)(previous) : next;
      try {
        window.localStorage.setItem(key, JSON.stringify(resolved));
      } catch {
        // storage blocked: keep the value for this page view only
        cache.set(key, { raw: JSON.stringify(resolved), value: resolved });
      }
      emit(key);
    },
    [getSnapshot, key],
  );

  return [value, setValue];
}
