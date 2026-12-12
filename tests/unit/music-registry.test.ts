import { describe, expect, it } from "vitest";

import type { MusicCatalogProvider } from "@/lib/music/provider";
import {
  createMusicProviderRegistry,
  MusicProviderNotConfiguredError,
  musicProviders,
} from "@/lib/music/registry";

/**
 * A stand-in provider for tests only. It proves the interface can be
 * implemented without touching any real music service, and plays nothing.
 */
function fakeProvider(id: string): MusicCatalogProvider {
  return {
    id,
    displayName: `Fake ${id}`,
    searchTracks: async () => ({ tracks: [] }),
    getTrack: async () => null,
    getAvailability: async (ref) => ({
      ref,
      requiresListenerAccount: false,
      terms: {
        interactiveStreaming: "unknown",
        groupListening: "unknown",
        commercialUse: "unknown",
        territories: { mode: "unknown" },
      },
    }),
    createPlaybackSession: async () => {
      throw new Error("The fake provider cannot play anything.");
    },
  };
}

describe("music provider registry", () => {
  it("registers and finds providers", () => {
    const registry = createMusicProviderRegistry();
    const provider = fakeProvider("a");
    registry.register(provider);
    expect(registry.get("a")).toBe(provider);
    expect(registry.require("a")).toBe(provider);
    expect(registry.list()).toEqual([provider]);
  });

  it("rejects a second provider with the same id", () => {
    const registry = createMusicProviderRegistry();
    registry.register(fakeProvider("a"));
    expect(() => registry.register(fakeProvider("a"))).toThrow(/already registered/);
  });

  it("reports a missing provider clearly", () => {
    const registry = createMusicProviderRegistry();
    expect(registry.get("nope")).toBeUndefined();
    expect(() => registry.require("nope")).toThrow(MusicProviderNotConfiguredError);
  });

  it("keeps registries separate from each other", () => {
    const one = createMusicProviderRegistry();
    const two = createMusicProviderRegistry();
    one.register(fakeProvider("a"));
    expect(two.list()).toEqual([]);
  });

  it("starts with no provider registered in the app: no music source is configured yet", () => {
    expect(musicProviders.list()).toEqual([]);
  });
});
